import { Client } from "pg";
import dotenv from "dotenv";

dotenv.config();
 
// Interfaz para metadata de esquemas
interface SchemaMetadata {
  column_count?: number;
  column_types?: string[];
  table_count?: number;
  schema_type?: string;
  [key: string]: any;
}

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
    throw error;
  }
}

// Función para enviar consulta a Ollama para procesamiento
async function processWithOllama(query: string, context: string): Promise<string> {
  const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
  const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.1:8b";

  try {
    const prompt = `Eres un experto en bases de datos SQL. Analiza el siguiente contexto de esquema de base de datos y responde a la consulta del usuario.

CONTEXTO DEL ESQUEMA:
${context}

CONSULTA DEL USUARIO:
${query}

INSTRUCCIONES:
1. Si el usuario pide información sobre tablas o columnas, proporciona detalles específicos
2. Si el usuario necesita SQL, genera consultas SQL válidas basadas en el esquema
3. Si el usuario quiere ordenar o filtrar resultados, sugiere la mejor manera de hacerlo
4. Explica las relaciones entre tablas cuando sea relevante
5. Proporciona ejemplos prácticos cuando sea apropiado

Responde de manera clara y útil:`;

    const response = await fetch(`${OLLAMA_URL}/api/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt: prompt,
        stream: false,
        options: {
          temperature: 0.3,
          top_p: 0.9,
        }
      }),
    });

    if (!response.ok) {
      throw new Error(`Error en Ollama API: ${response.statusText}`);
    }

    const data = await response.json();
    
    if (!data.response) {
      throw new Error("Respuesta vacía de Ollama");
    }
    
    return data.response;
  } catch (error: any) {
    console.error("Error procesando con Ollama:", error.message);
    if (error.message.includes("fetch")) {
      throw new Error("No se pudo conectar con Ollama. Verifica que esté corriendo en http://localhost:11434");
    }
    throw error;
  }
}

// Función para buscar esquemas similares
async function searchSchemas(query: string, limit: number = 5): Promise<void> {
  const pgClient = new Client(dbConfig);

  try {
    await pgClient.connect();
    console.log("✓ Conectado a PostgreSQL\n");

    // Verificar si existe la extensión pgvector
    const checkExtension = await pgClient.query(
      "SELECT * FROM pg_extension WHERE extname = 'vector'"
    );

    if (checkExtension.rows.length === 0) {
      console.log("❌ La extensión pgvector no está instalada.");
      return;
    }

    // Verificar si existen embeddings de esquemas
    const checkTable = await pgClient.query(
      "SELECT COUNT(*) as count FROM schema_embeddings"
    );

    if (parseInt(checkTable.rows[0].count) === 0) {
      console.log("❌ No hay esquemas vectorizados. Ejecuta primero: npm run embed-schema");
      return;
    }

    console.log(`🔍 Buscando esquemas similares a: "${query}"\n`);

    // Generar embedding de la consulta
    console.log("Generando embedding de la consulta...");
    const queryEmbedding = await getOllamaEmbedding(query);

    // Buscar esquemas similares usando similitud coseno
    const searchQuery = `
      SELECT 
        table_name,
        schema_content,
        metadata,
        1 - (embedding <=> $1) as similarity
      FROM schema_embeddings
      ORDER BY embedding <=> $1
      LIMIT $2;
    `;

    const result = await pgClient.query(searchQuery, [
      `[${queryEmbedding.join(",")}]`,
      limit
    ]);

    if (result.rows.length === 0) {
      console.log("No se encontraron esquemas similares.");
      return;
    }

    console.log(`📊 Resultados encontrados (${result.rows.length}):\n`);

    // Mostrar resultados de búsqueda
    result.rows.forEach((row, index) => {
      const similarity = (row.similarity * 100).toFixed(1);
      
      // Parsear metadata de manera segura
      let metadata: SchemaMetadata = {};
      try {
        metadata = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata;
      } catch (error) {
        console.log(`   ⚠️  Error parseando metadata para ${row.table_name}`);
        metadata = {};
      }
      
      console.log(`${index + 1}. ${row.table_name} (${similarity}% similar)`);
      console.log(`   ${row.schema_content.substring(0, 150)}...`);
      
      if (metadata.column_count) {
        console.log(`   Columnas: ${metadata.column_count}`);
      }
      
      if (metadata.column_types) {
        console.log(`   Tipos: ${metadata.column_types.join(', ')}`);
      }
      
      console.log("");
    });

    // Preparar contexto para Ollama
    const context = result.rows.map(row => {
      return `TABLA: ${row.table_name}\n${row.schema_content}\n`;
    }).join("\n" + "=".repeat(40) + "\n");

    // Enviar a Ollama para procesamiento
    console.log("\n🤖 Procesando con Ollama...");
    console.log("   Modelo:", process.env.OLLAMA_MODEL || "llama3.1:8b");
    console.log("   URL:", process.env.OLLAMA_URL || "http://localhost:11434");
    
    try {
      const ollamaResponse = await processWithOllama(query, context);
      
      console.log("\n📝 Respuesta de Ollama:");
      console.log("=" .repeat(60));
      console.log(ollamaResponse);
      console.log("=" .repeat(60));
      
      // Mostrar esquemas utilizados
      console.log("\n📚 Esquemas consultados:");
      for (const row of result.rows) {
        console.log(`   • ${row.table_name} (similitud: ${(row.similarity * 100).toFixed(1)}%)`);
      }
      
    } catch (ollamaError: any) {
      console.error("\n⚠️  Error procesando con Ollama:", ollamaError.message);
      console.log("   💡 Verifica que Ollama esté corriendo:");
      console.log("   1. ollama serve");
      console.log("   2. ollama pull llama3.2");
      console.log("   3. curl http://localhost:11434/api/tags");
      console.log("\n   Los resultados de búsqueda se muestran arriba.");
    }

  } catch (error: any) {
    console.error("❌ Error:", error.message);
  } finally {
    await pgClient.end();
  }
}

// Función principal
async function main() {
  const query = process.argv[2];
  
  if (!query) {
    console.log("🔍 Buscador de Esquemas con IA");
    console.log("=" .repeat(40));
    console.log("\nUso: npm run search-schema \"consulta sobre esquemas\"");
    console.log("\nEjemplos:");
    console.log("  npm run search-schema \"tablas de clientes\"");
    console.log("  npm run search-schema \"productos con precios\"");
    console.log("  npm run search-schema \"relaciones entre tablas\"");
    console.log("  npm run search-schema \"tablas de empleados\"");
    console.log("  npm run search-schema \"¿Cómo obtener todos los productos?\"");
    console.log("  npm run search-schema \"Genera SQL para clientes con pedidos\"");
    console.log("\n💡 El programa buscará esquemas similares y los enviará a Ollama para procesamiento.");
    return;
  }

  console.log("🚀 Iniciando búsqueda de esquemas con IA\n");
  await searchSchemas(query);
}

// Ejecutar
main();
