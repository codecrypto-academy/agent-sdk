import { Client } from "pg";
import dotenv from "dotenv";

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

// Función para enviar consulta a Ollama para procesamiento
async function processWithOllama(query: string, context: string): Promise<string> {
  const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
  const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.2";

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
    return data.response;
  } catch (error: any) {
    console.error("Error procesando con Ollama:", error.message);
    throw error;
  }
}

// Función para buscar esquemas similares usando vectores
async function searchSimilarSchemas(
  pgClient: Client,
  query: string,
  limit: number = 5
): Promise<any[]> {
  try {
    console.log(`🔍 Buscando esquemas similares para: "${query}"`);
    
    // Generar embedding de la consulta
    const queryEmbedding = await getOllamaEmbedding(query);
    
    // Buscar esquemas similares usando distancia coseno
    const searchQuery = `
      SELECT 
        table_name,
        schema_content,
        metadata,
        1 - (embedding <=> $1) AS similarity
      FROM schema_embeddings
      WHERE 1 - (embedding <=> $1) > 0.3
      ORDER BY embedding <=> $1
      LIMIT $2;
    `;
    
    const result = await pgClient.query(searchQuery, [
      `[${queryEmbedding.join(",")}]`,
      limit
    ]);
    
    console.log(`   Encontrados ${result.rows.length} esquemas similares`);
    return result.rows;
  } catch (error: any) {
    console.error("Error en búsqueda vectorial:", error.message);
    throw error;
  }
}

// Función para obtener todos los esquemas disponibles
async function getAllSchemas(pgClient: Client): Promise<any[]> {
  try {
    const query = `
      SELECT 
        table_name,
        schema_content,
        metadata,
        created_at
      FROM schema_embeddings
      ORDER BY table_name;
    `;
    
    const result = await pgClient.query(query);
    return result.rows;
  } catch (error: any) {
    console.error("Error obteniendo esquemas:", error.message);
    throw error;
  }
}

// Función para mostrar estadísticas de la base de datos
async function showDatabaseStats(pgClient: Client): Promise<void> {
  try {
    console.log("\n📊 Estadísticas de la base de datos de vectores:");
    
    // Contar total de esquemas
    const totalQuery = await pgClient.query("SELECT COUNT(*) as total FROM schema_embeddings");
    console.log(`   Total de esquemas indexados: ${totalQuery.rows[0].total}`);
    
    // Mostrar tablas disponibles
    const tablesQuery = await pgClient.query(`
      SELECT 
        table_name,
        metadata->>'column_count' as columns,
        metadata->>'table_count' as table_count
      FROM schema_embeddings 
      WHERE table_name != 'complete_schema'
      ORDER BY table_name
    `);
    
    console.log("\n📋 Tablas disponibles:");
    for (const row of tablesQuery.rows) {
      if (row.columns) {
        console.log(`   ${row.table_name}: ${row.columns} columnas`);
      } else if (row.table_count) {
        console.log(`   ${row.table_name}: ${row.table_count} tablas (esquema completo)`);
      }
    }
    
    // Verificar si existe el esquema completo
    const completeSchemaQuery = await pgClient.query(
      "SELECT table_name FROM schema_embeddings WHERE table_name = 'complete_schema'"
    );
    
    if (completeSchemaQuery.rows.length > 0) {
      console.log("   ✓ Esquema completo disponible");
    } else {
      console.log("   ⚠️  Esquema completo no disponible");
    }
    
  } catch (error: any) {
    console.error("Error obteniendo estadísticas:", error.message);
  }
}

// Función principal de consulta interactiva
async function interactiveQuery(): Promise<void> {
  const pgClient = new Client(dbConfig);
  
  try {
    await pgClient.connect();
    console.log("✓ Conectado a PostgreSQL\n");
    
    // Mostrar estadísticas
    await showDatabaseStats(pgClient);
    
    // Obtener argumentos de línea de comandos
    const args = process.argv.slice(2);
    const userQuery = args.join(" ");
    
    if (!userQuery) {
      console.log("\n💡 Uso: npm run query-schema \"tu consulta aquí\"");
      console.log("   Ejemplos:");
      console.log("   npm run query-schema \"¿Qué tablas hay disponibles?\"");
      console.log("   npm run query-schema \"¿Cómo se relacionan customers y orders?\"");
      console.log("   npm run query-schema \"Genera SQL para obtener todos los productos\"");
      console.log("   npm run query-schema \"¿Qué columnas tiene la tabla products?\"");
      return;
    }
    
    console.log(`\n🔍 Consulta: "${userQuery}"`);
    console.log("=" .repeat(60));
    
    // Buscar esquemas relevantes
    const similarSchemas = await searchSimilarSchemas(pgClient, userQuery, 3);
    
    if (similarSchemas.length === 0) {
      console.log("⚠️  No se encontraron esquemas relevantes. Mostrando todos los esquemas disponibles:");
      const allSchemas = await getAllSchemas(pgClient);
      similarSchemas.push(...allSchemas.slice(0, 3));
    }
    
    // Preparar contexto para Ollama
    const context = similarSchemas.map(schema => {
      return `TABLA: ${schema.table_name}\n${schema.schema_content}\n`;
    }).join("\n" + "=".repeat(40) + "\n");
    
    console.log("\n🤖 Procesando con Ollama...");
    console.log("   Modelo:", process.env.OLLAMA_MODEL || "llama3.2");
    
    // Enviar a Ollama para procesamiento
    const ollamaResponse = await processWithOllama(userQuery, context);
    
    console.log("\n📝 Respuesta de Ollama:");
    console.log("=" .repeat(60));
    console.log(ollamaResponse);
    console.log("=" .repeat(60));
    
    // Mostrar esquemas utilizados
    console.log("\n📚 Esquemas consultados:");
    for (const schema of similarSchemas) {
      console.log(`   • ${schema.table_name} (similitud: ${(schema.similarity * 100).toFixed(1)}%)`);
    }
    
  } catch (error: any) {
    console.error("❌ Error:", error.message);
    process.exit(1);
  } finally {
    await pgClient.end();
  }
}

// Función para listar todos los esquemas disponibles
async function listSchemas(): Promise<void> {
  const pgClient = new Client(dbConfig);
  
  try {
    await pgClient.connect();
    console.log("✓ Conectado a PostgreSQL\n");
    
    const schemas = await getAllSchemas(pgClient);
    
    console.log("📋 Esquemas disponibles en la base de datos:");
    console.log("=" .repeat(50));
    
    for (const schema of schemas) {
      console.log(`\n📊 ${schema.table_name}`);
      console.log(`   Creado: ${new Date(schema.created_at).toLocaleString()}`);
      
      if (schema.metadata) {
        const metadata = JSON.parse(schema.metadata);
        if (metadata.column_count) {
          console.log(`   Columnas: ${metadata.column_count}`);
        }
        if (metadata.table_count) {
          console.log(`   Tablas: ${metadata.table_count}`);
        }
        if (metadata.schema_type) {
          console.log(`   Tipo: ${metadata.schema_type}`);
        }
      }
      
      // Mostrar preview del contenido
      const preview = schema.schema_content.substring(0, 200);
      console.log(`   Preview: ${preview}${schema.schema_content.length > 200 ? '...' : ''}`);
    }
    
  } catch (error: any) {
    console.error("❌ Error:", error.message);
    process.exit(1);
  } finally {
    await pgClient.end();
  }
}

// Función principal
async function main() {
  const args = process.argv.slice(2);
  
  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    console.log("🔍 Consultor de Esquemas de Base de Datos con IA");
    console.log("=" .repeat(50));
    console.log("\nComandos disponibles:");
    console.log("  npm run query-schema \"tu consulta\"  - Consulta interactiva con IA");
    console.log("  npm run query-schema --list          - Listar todos los esquemas");
    console.log("  npm run query-schema --stats         - Mostrar estadísticas");
    console.log("\nEjemplos de consultas:");
    console.log("  \"¿Qué tablas hay disponibles?\"");
    console.log("  \"¿Cómo se relacionan customers y orders?\"");
    console.log("  \"Genera SQL para obtener todos los productos\"");
    console.log("  \"¿Qué columnas tiene la tabla products?\"");
    console.log("  \"Muéstrame la estructura de la tabla employees\"");
    return;
  }
  
  if (args[0] === "--list") {
    await listSchemas();
    return;
  }
  
  if (args[0] === "--stats") {
    const pgClient = new Client(dbConfig);
    try {
      await pgClient.connect();
      await showDatabaseStats(pgClient);
    } catch (error: any) {
      console.error("❌ Error:", error.message);
    } finally {
      await pgClient.end();
    }
    return;
  }
  
  // Consulta interactiva
  await interactiveQuery();
}

// Ejecutar
main();
