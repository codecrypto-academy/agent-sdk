import Anthropic from "@anthropic-ai/sdk";
import { Client } from "pg";
import dotenv from "dotenv";
import * as readline from "readline";

dotenv.config();

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// Configuración de PostgreSQL
const dbConfig = {
  host: "localhost",
  port: 5432,
  database: "postgres",
  user: "postgres",
  password: process.env.POSTGRES_PASSWORD || "mi_contraseña",
};

// Función para obtener embedding usando Ollama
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
    throw error;
  }
}

// Función para obtener embedding usando OpenAI
async function getOpenAIEmbedding(text: string): Promise<number[]> {
  const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

  if (!OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY no está configurada en .env");
  }

  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      input: text,
      model: "text-embedding-3-small",
    }),
  });

  if (!response.ok) {
    throw new Error(`Error en OpenAI API: ${response.statusText}`);
  }

  const data = await response.json();
  return data.data[0].embedding;
}

// Función para obtener embedding de la consulta según configuración
async function getQueryEmbedding(text: string): Promise<number[]> {
  if (process.env.USE_OPENAI === "true" && process.env.OPENAI_API_KEY) {
    return getOpenAIEmbedding(text);
  }
  return getOllamaEmbedding(text);
}

// Función para buscar código similar
async function searchSimilarCode(
  pgClient: Client,
  query: string,
  threshold: number = 0.7,
  limit: number = 5
) {
  console.log(`\n🔍 Buscando: "${query}"\n`);

  // Generar embedding de la consulta
  const queryEmbedding = await getQueryEmbedding(query);

  // Buscar en la base de datos
  const searchQuery = `
    SELECT
      file_path,
      file_content,
      1 - (embedding <=> $1::vector) AS similarity,
      metadata
    FROM code_embeddings
    WHERE 1 - (embedding <=> $1::vector) > $2
    ORDER BY embedding <=> $1::vector
    LIMIT $3;
  `;

  const result = await pgClient.query(searchQuery, [
    `[${queryEmbedding.join(",")}]`,
    threshold,
    limit,
  ]);

  return result.rows;
}

// Función para mostrar resultados
function displayResults(results: any[]) {
  if (results.length === 0) {
    console.log("❌ No se encontraron resultados similares.\n");
    console.log("Intenta:");
    console.log("  - Reducir el threshold de similitud");
    console.log("  - Usar términos más generales");
    console.log("  - Verificar que los archivos estén indexados\n");
    return;
  }

  console.log(`📋 Encontrados ${results.length} resultados:\n`);

  results.forEach((result, index) => {
    console.log(`${index + 1}. ${result.file_path}`);
    console.log(`   📊 Similitud: ${(result.similarity * 100).toFixed(2)}%`);

    // Mostrar metadata
    if (result.metadata) {
      const meta = result.metadata;
      console.log(`   📝 Líneas: ${meta.lines} | Tamaño: ${meta.size} bytes`);

      const features = [];
      if (meta.hasTypes) features.push("TypeScript");
      if (meta.hasAsync) features.push("Async");
      if (meta.hasImports) features.push("Imports");

      if (features.length > 0) {
        console.log(`   🏷️  Features: ${features.join(", ")}`);
      }
    }

    // Mostrar preview del código (primeras 3 líneas)
    const preview = result.file_content
      .split("\n")
      .slice(0, 3)
      .map((line: string) => `      ${line}`)
      .join("\n");

    console.log(`   💻 Preview:\n${preview}`);
    console.log("");
  });
}

// Función para obtener input del usuario
function getUserInput(prompt: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

// Función para búsqueda con Claude (RAG)
async function searchWithClaude(pgClient: Client, query: string) {
  console.log(`\n🤖 Buscando con Claude: "${query}"\n`);

  // Obtener resultados similares
  const results = await searchSimilarCode(pgClient, query, 0.5, 3);

  if (results.length === 0) {
    console.log("❌ No se encontró código relevante1.\n");
    return;
  }

  // Construir contexto para Claude
  const context = results
    .map(
      (r: any, i: number) =>
        `Archivo ${i + 1}: ${r.file_path}\n\`\`\`typescript\n${r.file_content}\n\`\`\``
    )
    .join("\n\n");

  // Consultar a Claude con el contexto
  const response = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2048,
    messages: [
      {
        role: "user",
        content: `Basándote en el siguiente código del proyecto, responde la pregunta del usuario.

Código relevante:
${context}

Pregunta: ${query}

Por favor, proporciona una respuesta clara y concisa, citando los archivos cuando sea relevante.`,
      },
    ],
  });

  console.log("🤖 Respuesta de Claude:\n");
  for (const block of response.content) {
    if (block.type === "text") {
      console.log(block.text);
    }
  }
  console.log("");
}

// Función principal interactiva
async function interactiveSearch() {
  console.log("🔎 Búsqueda Semántica de Código TypeScript\n");

  const pgClient = new Client(dbConfig);

  try {
    await pgClient.connect();
    console.log("✓ Conectado a PostgreSQL\n");

    // Verificar si hay datos
    const count = await pgClient.query("SELECT COUNT(*) FROM code_embeddings");
    const total = count.rows[0].count;

    if (total === 0) {
      console.log("⚠️  No hay archivos indexados.");
      console.log("Ejecuta primero: npx tsx embed-code.ts\n");
      process.exit(1);
    }

    console.log(`📊 Archivos indexados: ${total}\n`);
    console.log("Comandos disponibles:");
    console.log("  - Escribe una consulta en lenguaje natural");
    console.log("  - '/claude <pregunta>' - Usa Claude para responder (RAG)");
    console.log("  - '/stats' - Ver estadísticas de la base de datos");
    console.log("  - '/exit' - Salir\n");

    while (true) {
      const input = await getUserInput("🔍 Buscar: ");

      if (input.toLowerCase() === "/exit") {
        console.log("\n👋 ¡Hasta luego!\n");
        break;
      }

      if (input.toLowerCase() === "/stats") {
        const stats = await pgClient.query(`
          SELECT
            COUNT(*) as total,
            AVG(LENGTH(file_content)) as avg_size,
            SUM(LENGTH(file_content)) as total_size,
            COUNT(DISTINCT metadata->>'language') as languages
          FROM code_embeddings
        `);

        const s = stats.rows[0];
        console.log("\n📊 Estadísticas de la Base de Datos:");
        console.log(`   Total archivos: ${s.total}`);
        console.log(`   Tamaño promedio: ${Math.round(s.avg_size)} bytes`);
        console.log(`   Tamaño total: ${Math.round(s.total_size / 1024)} KB`);
        console.log(`   Lenguajes: ${s.languages}\n`);
        continue;
      }

      if (input.startsWith("/claude ")) {
        const question = input.substring(8);
        await searchWithClaude(pgClient, question);
        continue;
      }

      if (input.trim() === "") {
        continue;
      }

      // Búsqueda normal
      try {
        const results = await searchSimilarCode(pgClient, input, 0.6, 5);
        displayResults(results);
      } catch (error: any) {
        console.error("❌ Error en búsqueda:", error.message);
      }
    }
  } catch (error: any) {
    console.error("❌ Error:", error.message);
  } finally {
    await pgClient.end();
  }
}

// Modo de búsqueda única (para uso programático)
async function singleSearch(query: string) {
  const pgClient = new Client(dbConfig);

  try {
    await pgClient.connect();
    const results = await searchSimilarCode(pgClient, query, 0.6, 5);
    displayResults(results);
  } catch (error: any) {
    console.error("❌ Error:", error.message);
  } finally {
    await pgClient.end();
  }
}

// Ejecutar
const args = process.argv.slice(2);

if (args.length > 0) {
  // Modo búsqueda única con argumento
  singleSearch(args.join(" "));
} else {
  // Modo interactivo
  interactiveSearch();
}
