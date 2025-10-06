# Base de Datos Vectorial para Código TypeScript

Sistema de búsqueda semántica de código usando PostgreSQL + pgvector.

## 📋 Requisitos Previos

1. Docker instalado
2. Node.js y npm
3. API Key de OpenAI (para generar embeddings)

## 🚀 Configuración Rápida

### 1. Iniciar PostgreSQL con Docker

```bash
docker run --name my-postgres \
  -e POSTGRES_PASSWORD=mi_contraseña \
  -p 5432:5432 \
  -d postgres
```

### 2. Instalar la extensión pgvector

```bash
# Acceder al contenedor
docker exec -it my-postgres bash

# Dentro del contenedor
apt-get update
apt-get install -y postgresql-15-pgvector

# Salir del contenedor
exit
```

### 3. Configurar la base de datos

```bash
# Ejecutar script de configuración
docker exec -i my-postgres psql -U postgres < setup-vector-db.sql
```

### 4. Instalar dependencias de Node.js

```bash
npm install pg @anthropic-ai/sdk dotenv
npm install --save-dev @types/pg
```

### 5. Configurar variables de entorno

Edita tu archivo `.env`:

```env
ANTHROPIC_API_KEY=tu_api_key_aqui
OPENAI_API_KEY=tu_openai_key_aqui
POSTGRES_PASSWORD=mi_contraseña
```

## 📦 Scripts Disponibles

### 1. `embed-code.ts` - Indexar archivos TypeScript

Escanea el proyecto y genera embeddings vectoriales de todos los archivos `.ts` y `.tsx`.

```bash
npx tsx embed-code.ts
```

**Características:**
- ✅ Encuentra automáticamente archivos TypeScript en el proyecto
- ✅ Genera embeddings usando OpenAI (text-embedding-3-small)
- ✅ Extrae metadata (líneas, tamaño, imports, tipos, etc.)
- ✅ Guarda en PostgreSQL con índice vectorial HNSW
- ✅ Actualiza archivos existentes automáticamente

**Ejemplo de salida:**
```
📄 Procesando: /Users/proyecto/form-agent.ts
   Tamaño: 5432 caracteres
   Generando embedding...
   ✓ Guardado con ID: 1

📊 Estadísticas:
   Total archivos indexados: 3
   Tamaño promedio: 4821 caracteres
```

### 2. `search-code.ts` - Búsqueda semántica

Busca código usando lenguaje natural.

```bash
# Modo interactivo
npx tsx search-code.ts

# Búsqueda única
npx tsx search-code.ts "función para crear formularios"
```

**Comandos disponibles:**
- Escribe una consulta en lenguaje natural
- `/claude <pregunta>` - Usa Claude para responder usando RAG
- `/stats` - Ver estadísticas de la base de datos
- `/exit` - Salir

**Ejemplo de búsqueda:**
```
🔍 Buscar: función para generar embeddings

📋 Encontrados 2 resultados:

1. /Users/proyecto/embed-code.ts
   📊 Similitud: 87.45%
   📝 Líneas: 145 | Tamaño: 5432 bytes
   🏷️  Features: TypeScript, Async, Imports
   💻 Preview:
      import Anthropic from "@anthropic-ai/sdk";
      import { Client } from "pg";
      import dotenv from "dotenv";
```

**Ejemplo con Claude (RAG):**
```
🔍 Buscar: /claude ¿Cómo funciona el agente de formularios?

🤖 Respuesta de Claude:

El agente de formularios (form-agent.ts) funciona usando el Agent SDK de Anthropic...
```

## 🗄️ Estructura de la Base de Datos

### Tabla: `code_embeddings`

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `id` | SERIAL | ID único |
| `file_path` | VARCHAR(500) | Ruta del archivo |
| `file_content` | TEXT | Contenido del archivo |
| `embedding` | vector(1536) | Vector de embeddings |
| `metadata` | JSONB | Metadata (líneas, tipos, etc.) |
| `created_at` | TIMESTAMP | Fecha de creación |
| `updated_at` | TIMESTAMP | Fecha de actualización |

### Índices

- **HNSW Index**: Búsqueda vectorial rápida usando distancia coseno
- **File Path Index**: Búsqueda por ruta de archivo
- **GIN Index**: Búsqueda en metadata JSON

## 🔍 Función de Búsqueda SQL

```sql
-- Buscar código similar
SELECT
  file_path,
  file_content,
  1 - (embedding <=> '[vector_consulta]'::vector) AS similarity,
  metadata
FROM code_embeddings
WHERE 1 - (embedding <=> '[vector_consulta]'::vector) > 0.7
ORDER BY embedding <=> '[vector_consulta]'::vector
LIMIT 10;
```

## 📊 Ejemplo Completo de Uso

```bash
# 1. Iniciar PostgreSQL
docker run --name my-postgres \
  -e POSTGRES_PASSWORD=mi_contraseña \
  -p 5432:5432 \
  -d postgres

# 2. Instalar pgvector
docker exec -it my-postgres bash
apt-get update && apt-get install -y postgresql-15-pgvector
exit

# 3. Configurar base de datos
docker exec -i my-postgres psql -U postgres < setup-vector-db.sql

# 4. Instalar dependencias
npm install pg @types/pg

# 5. Configurar .env
echo "OPENAI_API_KEY=sk-..." >> .env
echo "POSTGRES_PASSWORD=mi_contraseña" >> .env

# 6. Indexar archivos
npx tsx embed-code.ts

# 7. Buscar código
npx tsx search-code.ts
```

## 🎯 Casos de Uso

### 1. Búsqueda de funcionalidades
```
🔍 "función para validar formularios"
```

### 2. Búsqueda de patrones
```
🔍 "código que usa async/await con try/catch"
```

### 3. Búsqueda por tecnología
```
🔍 "componentes de React con hooks"
```

### 4. Preguntas con Claude (RAG)
```
🔍 /claude ¿Cómo se conecta a la base de datos?
🔍 /claude Explica el sistema de embeddings
```

## 🛠️ Mantenimiento

### Ver archivos indexados
```bash
docker exec -it my-postgres psql -U postgres -c "SELECT file_path, metadata FROM code_embeddings;"
```

### Limpiar base de datos
```bash
docker exec -it my-postgres psql -U postgres -c "TRUNCATE code_embeddings;"
```

### Re-indexar archivos modificados
```bash
npx tsx embed-code.ts
```

### Backup de la base de datos
```bash
docker exec my-postgres pg_dump -U postgres > backup.sql
```

## 💡 Tips y Mejores Prácticas

1. **Embeddings**: Usa `text-embedding-3-small` para balance costo/calidad
2. **Threshold**: Ajusta el umbral de similitud según necesites (0.6-0.8)
3. **Límite**: Empieza con 5-10 resultados máximos
4. **Actualización**: Re-ejecuta `embed-code.ts` cuando cambies código
5. **Metadata**: Aprovecha los filtros JSON para búsquedas específicas

## 🔗 Recursos

- [pgvector](https://github.com/pgvector/pgvector)
- [OpenAI Embeddings](https://platform.openai.com/docs/guides/embeddings)
- [PostgreSQL Vector Types](https://github.com/pgvector/pgvector#vector-type)
- [Anthropic Agent SDK](https://github.com/anthropics/anthropic-sdk-typescript)

## 🐛 Troubleshooting

### Error: "extension pgvector does not exist"
```bash
docker exec -it my-postgres bash
apt-get update && apt-get install -y postgresql-15-pgvector
exit
docker restart my-postgres
```

### Error: "OPENAI_API_KEY no está configurada"
Asegúrate de tener `OPENAI_API_KEY` en tu archivo `.env`

### Error de conexión a PostgreSQL
Verifica que el contenedor esté corriendo:
```bash
docker ps | grep my-postgres
```

### Sin resultados de búsqueda
1. Verifica que hay archivos indexados: `SELECT COUNT(*) FROM code_embeddings;`
2. Reduce el threshold de similitud
3. Usa términos más generales
