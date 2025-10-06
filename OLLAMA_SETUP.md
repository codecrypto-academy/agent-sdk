# Configuración con Ollama (Local)

Guía para usar Ollama en lugar de OpenAI para generar embeddings de forma local y gratuita.

## 🚀 Ventajas de Ollama

- ✅ **Gratis**: No requiere API keys ni pagos
- ✅ **Local**: Tus datos no salen de tu máquina
- ✅ **Rápido**: Sin latencia de red
- ✅ **Privado**: 100% privacidad de tu código

## 📦 Instalación de Ollama

### macOS

```bash
# Opción 1: Descargar desde la web
# Visita: https://ollama.ai/download

# Opción 2: Con Homebrew
brew install ollama
```

### Linux

```bash
curl -fsSL https://ollama.ai/install.sh | sh
```

### Windows

Descarga desde: https://ollama.ai/download

## 🤖 Configuración del Modelo de Embeddings

### 1. Descargar el modelo (recomendado: nomic-embed-text)

```bash
# Modelo optimizado para embeddings de texto (768 dimensiones)
ollama pull nomic-embed-text

# Alternativas:
# ollama pull mxbai-embed-large  # 1024 dimensiones
# ollama pull all-minilm         # 384 dimensiones (más rápido, menos preciso)
```

### 2. Verificar instalación

```bash
# Ver modelos instalados
ollama list

# Probar el modelo
curl http://localhost:11434/api/embeddings -d '{
  "model": "nomic-embed-text",
  "prompt": "Hello, world!"
}'
```

## ⚙️ Configuración del Proyecto

### 1. Actualizar la base de datos para dimensión de Ollama

El modelo `nomic-embed-text` genera vectores de **768 dimensiones** (no 1536 como OpenAI).

Necesitas actualizar la base de datos:

```sql
-- Conectar a PostgreSQL
docker exec -it my-postgres psql -U postgres

-- Modificar la tabla para 768 dimensiones
ALTER TABLE code_embeddings
DROP COLUMN embedding;

ALTER TABLE code_embeddings
ADD COLUMN embedding vector(768);

-- Recrear el índice
DROP INDEX IF EXISTS code_embeddings_embedding_idx;

CREATE INDEX code_embeddings_embedding_idx
ON code_embeddings
USING hnsw (embedding vector_cosine_ops);
```

O elimina la tabla y vuelve a crearla:

```bash
# Recrear desde cero
docker exec -it my-postgres psql -U postgres -c "DROP TABLE IF EXISTS code_embeddings, search_history;"
docker exec -i my-postgres psql -U postgres < setup-vector-db-ollama.sql
```

### 2. Configurar variables de entorno

Edita tu archivo `.env`:

```env
# Anthropic (para el agente)
ANTHROPIC_API_KEY=tu_api_key_aqui

# PostgreSQL
POSTGRES_PASSWORD=mi_contraseña

# Ollama (configuración por defecto)
OLLAMA_URL=http://localhost:11434
OLLAMA_EMBEDDING_MODEL=nomic-embed-text

# Opcional: usar OpenAI en lugar de Ollama
# USE_OPENAI=true
# OPENAI_API_KEY=sk-...
```

## 📊 Crear Script de Base de Datos para Ollama

Crea un archivo `setup-vector-db-ollama.sql`:

```sql
-- Script adaptado para embeddings de Ollama (768 dimensiones)
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS code_embeddings (
    id SERIAL PRIMARY KEY,
    file_path VARCHAR(500) NOT NULL UNIQUE,
    file_content TEXT NOT NULL,
    embedding vector(768),  -- 768 para nomic-embed-text
    metadata JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS code_embeddings_embedding_idx
ON code_embeddings
USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS code_embeddings_file_path_idx
ON code_embeddings(file_path);

CREATE INDEX IF NOT EXISTS code_embeddings_metadata_idx
ON code_embeddings
USING GIN (metadata);

-- Función de búsqueda actualizada para 768 dimensiones
CREATE OR REPLACE FUNCTION search_similar_code(
    query_embedding vector(768),
    match_threshold FLOAT DEFAULT 0.7,
    match_count INT DEFAULT 10
)
RETURNS TABLE (
    file_path VARCHAR,
    file_content TEXT,
    similarity FLOAT,
    metadata JSONB
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        code_embeddings.file_path,
        code_embeddings.file_content,
        1 - (code_embeddings.embedding <=> query_embedding) AS similarity,
        code_embeddings.metadata
    FROM code_embeddings
    WHERE 1 - (code_embeddings.embedding <=> query_embedding) > match_threshold
    ORDER BY code_embeddings.embedding <=> query_embedding
    LIMIT match_count;
END;
$$ LANGUAGE plpgsql;
```

## 🔧 Uso del Sistema

### 1. Iniciar Ollama

```bash
# macOS/Linux
ollama serve

# Verificar que está corriendo
curl http://localhost:11434/api/tags
```

### 2. Indexar archivos TypeScript

```bash
# Asegúrate de NO tener USE_OPENAI=true en .env
npm run embed
```

**Salida esperada:**
```
🚀 Iniciando proceso de embeddings para código TypeScript

✓ Conectado a PostgreSQL

📁 Encontrados 3 archivos TypeScript

✓ Usando Ollama para generar embeddings
   Modelo: nomic-embed-text

📄 Procesando: /Users/proyecto/hello-agent.ts
   Tamaño: 4325 caracteres
   Generando embedding...
   ✓ Guardado con ID: 1

📊 Estadísticas:
   Total archivos indexados: 3
   Tamaño promedio: 4821 caracteres

✅ Proceso completado!
```

### 3. Buscar código

```bash
npm run search
```

**Ejemplo de uso:**
```
🔎 Búsqueda Semántica de Código TypeScript

✓ Conectado a PostgreSQL

📊 Archivos indexados: 3

🔍 Buscar: función para crear directorios

📋 Encontrados 1 resultados:

1. /Users/proyecto/hello-agent.ts
   📊 Similitud: 82.34%
   📝 Líneas: 139 | Tamaño: 4325 bytes
   🏷️  Features: TypeScript, Async, Imports
```

## 📊 Comparación de Modelos

| Modelo | Dimensiones | Velocidad | Precisión | Recomendado para |
|--------|-------------|-----------|-----------|------------------|
| nomic-embed-text | 768 | Medio | Alta | **Código (recomendado)** |
| mxbai-embed-large | 1024 | Lento | Muy Alta | Proyectos grandes |
| all-minilm | 384 | Rápido | Media | Prototipos rápidos |

## 🔄 Cambiar entre Ollama y OpenAI

### Usar Ollama (por defecto)

```bash
# En .env, NO incluyas o comenta:
# USE_OPENAI=true
```

### Usar OpenAI

```bash
# En .env:
USE_OPENAI=true
OPENAI_API_KEY=sk-...
```

## 🐛 Troubleshooting

### Error: "connect ECONNREFUSED ::1:11434"

Ollama no está corriendo. Inicia el servidor:

```bash
ollama serve
```

### Error: "model 'nomic-embed-text' not found"

Descarga el modelo:

```bash
ollama pull nomic-embed-text
```

### Error: dimensión de vector incorrecta

Verifica que la tabla use la dimensión correcta:

```sql
-- Ver dimensión actual
SELECT
  column_name,
  udt_name,
  (information_schema._pg_char_max_length(information_schema._pg_truetypid(a.*, t.*), information_schema._pg_truetypmod(a.*, t.*)))::information_schema.cardinal_number AS character_maximum_length
FROM information_schema.columns c
JOIN pg_attribute a ON a.attname = c.column_name
JOIN pg_type t ON a.atttypid = t.oid
WHERE table_name = 'code_embeddings' AND column_name = 'embedding';

-- Si es diferente de 768, recrea la tabla
```

### Verificar conexión a Ollama

```bash
# Verificar que Ollama está corriendo
curl http://localhost:11434/api/tags

# Probar embeddings
curl http://localhost:11434/api/embeddings -d '{
  "model": "nomic-embed-text",
  "prompt": "test"
}' | jq '.embedding | length'

# Debe devolver: 768
```

## 💡 Tips de Rendimiento

1. **Primera vez**: La primera ejecución será más lenta mientras Ollama carga el modelo en memoria
2. **RAM**: nomic-embed-text requiere ~1GB de RAM
3. **GPU**: Si tienes GPU NVIDIA, Ollama la usará automáticamente para mayor velocidad
4. **Batch**: Para muchos archivos, Ollama procesa más rápido que OpenAI (sin rate limits)

## 🔗 Recursos

- [Ollama Documentation](https://github.com/ollama/ollama/blob/main/docs/api.md)
- [nomic-embed-text Model](https://ollama.ai/library/nomic-embed-text)
- [Embedding Models Comparison](https://huggingface.co/spaces/mteb/leaderboard)
