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

// Interfaz para representar una tabla del esquema
interface TableSchema {
  name: string;
  columns: ColumnSchema[];
  description?: string;
}

interface ColumnSchema {
  name: string;
  type: string;
  nullable: boolean;
  primaryKey?: boolean;
  foreignKey?: {
    table: string;
    column: string;
  };
}

// Función para extraer esquemas de tablas del archivo SQL
function extractTableSchemas(sqlContent: string): TableSchema[] {
  const tables: TableSchema[] = [];
  const lines = sqlContent.split('\n');
  
  let currentTable: TableSchema | null = null;
  let inTableDefinition = false;
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    
    // Detectar inicio de definición de tabla
    if (line.startsWith('CREATE TABLE')) {
      const tableName = line.match(/CREATE TABLE\s+(\w+)/i)?.[1];
      if (tableName) {
        currentTable = {
          name: tableName,
          columns: []
        };
        inTableDefinition = true;
        console.log(`🔍 Encontrada tabla: ${tableName}`);
        continue;
      }
    }
    
    // Detectar fin de definición de tabla
    if (inTableDefinition && line === ');') {
      if (currentTable) {
        console.log(`   ✓ Procesadas ${currentTable.columns.length} columnas`);
        tables.push(currentTable);
        currentTable = null;
        inTableDefinition = false;
      }
      continue;
    }
    
    // Procesar columnas dentro de la definición de tabla
    if (inTableDefinition && currentTable && line && !line.startsWith('--') && !line.startsWith('---')) {
      // Patrón más flexible para capturar columnas
      const columnMatch = line.match(/^\s*(\w+)\s+([^,\s]+(?:\([^)]+\))?[^,]*?)(?:\s*,|\s*$)/);
      if (columnMatch) {
        const [, columnName, columnType] = columnMatch;
        const isNullable = !line.includes('NOT NULL');
        const isPrimaryKey = line.includes('PRIMARY KEY');
        
        // Limpiar el tipo de columna
        const cleanType = columnType.replace(/\s*,\s*$/, '').trim();
        
        currentTable.columns.push({
          name: columnName,
          type: cleanType,
          nullable: isNullable,
          primaryKey: isPrimaryKey
        });
        
        console.log(`     - ${columnName}: ${cleanType} ${isNullable ? '(nullable)' : '(NOT NULL)'} ${isPrimaryKey ? '[PK]' : ''}`);
      }
    }
  }
  
  return tables;
}

// Función para generar descripción textual del esquema de una tabla
function generateTableDescription(table: TableSchema): string {
  const columnDescriptions = table.columns.map(col => {
    let desc = `${col.name} (${col.type})`;
    if (col.primaryKey) desc += ' [PRIMARY KEY]';
    if (!col.nullable) desc += ' [NOT NULL]';
    return desc;
  }).join(', ');
  
  return `Tabla ${table.name}: ${columnDescriptions}`;
}

// Función para generar descripción completa del esquema de base de datos
function generateSchemaDescription(tables: TableSchema[]): string {
  const tableDescriptions = tables.map(table => generateTableDescription(table));
  
  return `Esquema de base de datos Northwind con ${tables.length} tablas:
${tableDescriptions.join('\n')}

Relaciones principales:
- customers -> orders (customer_id)
- employees -> orders (employee_id) 
- products -> order_details (product_id)
- categories -> products (category_id)
- suppliers -> products (supplier_id)
- orders -> order_details (order_id)
- shippers -> orders (ship_via)
- territories -> employee_territories (territory_id)
- region -> territories (region_id)`;
}

// Función para crear la tabla de embeddings de esquemas
async function createSchemaEmbeddingsTable(pgClient: Client): Promise<void> {
  const createTableQuery = `
    CREATE TABLE IF NOT EXISTS schema_embeddings (
      id SERIAL PRIMARY KEY,
      table_name VARCHAR(255) UNIQUE,
      schema_content TEXT NOT NULL,
      embedding VECTOR(768),
      metadata JSONB,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `;
  
  await pgClient.query(createTableQuery);
  
  // Asegurar que la columna table_name tenga constraint UNIQUE si la tabla ya existía
  try {
    await pgClient.query(`
      ALTER TABLE schema_embeddings 
      ADD CONSTRAINT schema_embeddings_table_name_unique UNIQUE (table_name);
    `);
  } catch (error: any) {
    // Si el constraint ya existe, ignorar el error
    if (!error.message.includes('already exists')) {
      throw error;
    }
  }
  
  console.log("✓ Tabla schema_embeddings creada/verificada");
}

// Función para procesar y vectorizar un esquema de tabla
async function processTableSchema(
  pgClient: Client,
  table: TableSchema
): Promise<void> {
  try {
    console.log(`\n📊 Procesando tabla: ${table.name}`);
    console.log(`   Columnas: ${table.columns.length}`);
    
    const schemaDescription = generateTableDescription(table);
    console.log(`   Descripción: ${schemaDescription.substring(0, 100)}...`);
    
    // Imprimir el texto completo que se va a vectorizar
    console.log("\n📝 Texto completo a vectorizar:");
    console.log("=".repeat(60));
    console.log(schemaDescription);
    console.log("=".repeat(60));
    
    // Generar embedding
    console.log("\n   Generando embedding... OLLAMA MODELS");
    const embedding = await getOllamaEmbedding(schemaDescription);
    
    // Metadata adicional
    const metadata = {
      table_name: table.name,
      column_count: table.columns.length,
      has_primary_key: table.columns.some(col => col.primaryKey),
      column_types: [...new Set(table.columns.map(col => col.type))],
      nullable_columns: table.columns.filter(col => col.nullable).length,
      required_columns: table.columns.filter(col => !col.nullable).length
    };
    
    // Insertar o actualizar en la base de datos
    const query = `
      INSERT INTO schema_embeddings (table_name, schema_content, embedding, metadata)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (table_name)
      DO UPDATE SET
        schema_content = EXCLUDED.schema_content,
        embedding = EXCLUDED.embedding,
        metadata = EXCLUDED.metadata,
        updated_at = CURRENT_TIMESTAMP
      RETURNING id;
    `;
    
    const result = await pgClient.query(query, [
      table.name,
      schemaDescription,
      `[${embedding.join(",")}]`, // Formato de vector para PostgreSQL
      JSON.stringify(metadata),
    ]);
    
    console.log(`   ✓ Guardado con ID: ${result.rows[0].id}`);
  } catch (error: any) {
    console.error(`   ✗ Error procesando tabla ${table.name}:`, error.message);
  }
}

// Función para procesar el esquema completo de la base de datos
async function processCompleteSchema(
  pgClient: Client,
  tables: TableSchema[]
): Promise<void> {
  try {
    console.log(`\n📊 Procesando esquema completo de la base de datos`);
    
    const schemaDescription = generateSchemaDescription(tables);
    console.log(`   Descripción: ${schemaDescription.substring(0, 150)}...`);
    
    // Imprimir el texto completo que se va a vectorizar
    console.log("\n📝 Texto completo del esquema a vectorizar:");
    console.log("=".repeat(80));
    console.log(schemaDescription);
    console.log("=".repeat(80));
    
    // Generar embedding
    console.log("\n   Generando embedding...");
    const embedding = await getOllamaEmbedding(schemaDescription);
    
    // Metadata del esquema completo
    const metadata = {
      type: 'complete_schema',
      table_count: tables.length,
      total_columns: tables.reduce((sum, table) => sum + table.columns.length, 0),
      table_names: tables.map(table => table.name),
      schema_type: 'northwind'
    };
    
    // Insertar o actualizar en la base de datos
    const query = `
      INSERT INTO schema_embeddings (table_name, schema_content, embedding, metadata)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (table_name)
      DO UPDATE SET
        schema_content = EXCLUDED.schema_content,
        embedding = EXCLUDED.embedding,
        metadata = EXCLUDED.metadata,
        updated_at = CURRENT_TIMESTAMP
      RETURNING id;
    `;
    
    const result = await pgClient.query(query, [
      'complete_schema',
      schemaDescription,
      `[${embedding.join(",")}]`,
      JSON.stringify(metadata),
    ]);
    
    console.log(`   ✓ Esquema completo guardado con ID: ${result.rows[0].id}`);
  } catch (error: any) {
    console.error(`   ✗ Error procesando esquema completo:`, error.message);
  }
}

// Función principal
async function main() {
  console.log("🚀 Iniciando vectorización del esquema Northwind\n");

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

    // Crear tabla para embeddings de esquemas
    await createSchemaEmbeddingsTable(pgClient);
    
    // Limpiar datos existentes antes de procesar
    console.log("🧹 Limpiando datos existentes...");
    await pgClient.query("DELETE FROM schema_embeddings");
    console.log("✓ Datos existentes eliminados\n");

    // Leer archivo SQL de Northwind
    const sqlFilePath = path.join(process.cwd(), 'nortwind.sql');
    
    if (!fs.existsSync(sqlFilePath)) {
      console.error("❌ No se encontró el archivo nortwind.sql");
      process.exit(1);
    }

    console.log("📄 Leyendo archivo nortwind.sql...");
    const sqlContent = fs.readFileSync(sqlFilePath, 'utf-8');
    console.log(`   Tamaño: ${sqlContent.length} caracteres\n`);

    // Extraer esquemas de tablas
    console.log("🔍 Extrayendo esquemas de tablas...");
    const tables = extractTableSchemas(sqlContent);
    console.log(`   Encontradas ${tables.length} tablas\n`);

    if (tables.length === 0) {
      console.log("No se encontraron definiciones de tablas");
      process.exit(0);
    }

    console.log("✓ Usando Ollama para generar embeddings\n");
    console.log("   Modelo: " + (process.env.OLLAMA_EMBEDDING_MODEL || "nomic-embed-text") + "\n");

    // Procesar cada tabla individualmente
    for (const table of tables) {
      await processTableSchema(pgClient, table);
    }

    // Procesar esquema completo
    await processCompleteSchema(pgClient, tables);

    // Mostrar estadísticas
    const stats = await pgClient.query(
      "SELECT COUNT(*) as total, AVG(LENGTH(schema_content)) as avg_size FROM schema_embeddings"
    );

    console.log("\n📊 Estadísticas:");
    console.log(`   Total esquemas indexados: ${stats.rows[0].total}`);
    console.log(`   Tamaño promedio: ${Math.round(stats.rows[0].avg_size)} caracteres`);

    // Mostrar tablas procesadas
    const tableList = await pgClient.query(
      "SELECT table_name, metadata->>'column_count' as columns FROM schema_embeddings WHERE table_name != 'complete_schema' ORDER BY table_name"
    );

    console.log("\n📋 Tablas procesadas:");
    for (const row of tableList.rows) {
      console.log(`   ${row.table_name}: ${row.columns} columnas`);
    }

    console.log("\n✅ Vectorización del esquema completada!");

  } catch (error: any) {
    console.error("❌ Error:", error.message);
    process.exit(1);
  } finally {
    await pgClient.end();
  }
}

// Ejecutar
main();
