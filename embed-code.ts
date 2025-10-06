import { Client } from "pg";
import dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

dotenv.config();

// Configuración de PostgreSQL
const dbConfig = {
  host: "localhost",
  port: 5432,
  database: "postgres",
  user: "postgres",
  password: process.env.POSTGRES_PASSWORD || "mi_contraseña",
};

// Función para obtener embeddings usando Ollama
async function getOllamaEmbedding(text: string): Promise<number[]> {
  const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
  const OLLAMA_MODEL = process.env.OLLAMA_EMBEDDING_MODEL || "nomic-embed-text";

  try {
    const response = await fetch(`${OLLAMA_URL}/api/embeddings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt: text,
      }),
    });

    if (!response.ok) {
      throw new Error(`Error en Ollama API: ${response.statusText}`);
    }

    const data = await response.json();
    return data.embedding;
  } catch (error: any) {
    console.error("Error generando embedding con Ollama:", error.message);
    console.log("\n💡 Asegúrate de tener Ollama corriendo:");
    console.log("   1. Instalar: https://ollama.ai/download");
    console.log("   2. Descargar modelo: ollama pull nomic-embed-text");
    console.log("   3. Verificar: curl http://localhost:11434/api/tags");
    throw error;
  }
}


// Función para extraer metadata del archivo
function extractMetadata(filePath: string, content: string) {
  const lines = content.split("\n");
  const extension = path.extname(filePath);

  return {
    language: extension === ".ts" ? "typescript" : "javascript",
    lines: lines.length,
    size: content.length,
    hasImports: content.includes("import"),
    hasExports: content.includes("export"),
    hasTypes: content.includes("interface") || content.includes("type "),
    hasAsync: content.includes("async"),
  };
}

// Función para procesar archivo TypeScript
async function processFile(
  pgClient: Client,
  filePath: string
): Promise<void> {
  try {
    const content = fs.readFileSync(filePath, "utf-8");

    console.log(`\n📄 Procesando: ${filePath}`);
    console.log(`   Tamaño: ${content.length} caracteres`);

    // Generar embedding
    console.log("   Generando embedding...");
    const embedding = await getOllamaEmbedding(content);

    // Extraer metadata
    const metadata = extractMetadata(filePath, content);

    // Insertar o actualizar en la base de datos
    const query = `
      INSERT INTO code_embeddings (file_path, file_content, embedding, metadata)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (file_path)
      DO UPDATE SET
        file_content = EXCLUDED.file_content,
        embedding = EXCLUDED.embedding,
        metadata = EXCLUDED.metadata,
        updated_at = CURRENT_TIMESTAMP
      RETURNING id;
    `;

    const result = await pgClient.query(query, [
      filePath,
      content,
      `[${embedding.join(",")}]`, // Formato de vector para PostgreSQL
      JSON.stringify(metadata),
    ]);

    console.log(`   ✓ Guardado con ID: ${result.rows[0].id}`);
  } catch (error: any) {
    console.error(`   ✗ Error procesando ${filePath}:`, error.message);
  }
}

// Función para encontrar archivos TypeScript en el proyecto
function findTypeScriptFiles(dir: string, fileList: string[] = []): string[] {
  const files = fs.readdirSync(dir);

  for (const file of files) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);

    if (stat.isDirectory()) {
      // Ignorar node_modules, .git, dist, etc.
      if (!["node_modules", ".git", "dist", "build", ".next"].includes(file)) {
        findTypeScriptFiles(filePath, fileList);
      }
    } else if (file.endsWith(".ts") || file.endsWith(".tsx")) {
      fileList.push(filePath);
    }
  }

  return fileList;
}

// Función principal
async function main() {
  console.log("🚀 Iniciando proceso de embeddings para código TypeScript\n");

  // Conectar a PostgreSQL
  const pgClient = new Client(dbConfig);

  try {
    await pgClient.connect();
    console.log("✓ Conectado a PostgreSQL\n");

    // Verificar si existe la extensión pgvector
    const checkExtension = await pgClient.query(
      "SELECT * FROM pg_extension WHERE extname = 'vector'"
    );

    if (checkExtension.rows.length === 0) {
      console.log("⚠️  La extensión pgvector no está instalada.");
      console.log("Ejecuta: docker exec -i my-postgres psql -U postgres < setup-vector-db.sql");
      process.exit(1);
    }

    // Encontrar archivos TypeScript
    const projectRoot = process.cwd();
    const tsFiles = findTypeScriptFiles(projectRoot);

    console.log(`📁 Encontrados ${tsFiles.length} archivos TypeScript\n`);

    if (tsFiles.length === 0) {
      console.log("No se encontraron archivos .ts o .tsx");
      process.exit(0);
    }

    console.log("✓ Usando Ollama para generar embeddings\n");
    console.log("   Modelo: " + (process.env.OLLAMA_EMBEDDING_MODEL || "nomic-embed-text") + "\n");

    // Procesar cada archivo
    for (const file of tsFiles) {
      await processFile(pgClient, file);
    }

    // Mostrar estadísticas
    const stats = await pgClient.query(
      "SELECT COUNT(*) as total, AVG(LENGTH(file_content)) as avg_size FROM code_embeddings"
    );

    console.log("\n📊 Estadísticas:");
    console.log(`   Total archivos indexados: ${stats.rows[0].total}`);
    console.log(`   Tamaño promedio: ${Math.round(stats.rows[0].avg_size)} caracteres`);

    console.log("\n✅ Proceso completado!");

  } catch (error: any) {
    console.error("❌ Error:", error.message);
    process.exit(1);
  } finally {
    await pgClient.end();
  }
}

// Ejecutar
main();
