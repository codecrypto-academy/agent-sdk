-- Script de configuración de PostgreSQL con pgvector
-- Optimizado para embeddings de Ollama (nomic-embed-text: 768 dimensiones)

-- Habilitar la extensión pgvector
CREATE EXTENSION IF NOT EXISTS vector;

-- Crear tabla para almacenar los archivos TypeScript y sus embeddings
CREATE TABLE IF NOT EXISTS code_embeddings (
    id SERIAL PRIMARY KEY,
    file_path VARCHAR(500) NOT NULL UNIQUE,
    file_content TEXT NOT NULL,
    embedding vector(768), -- Dimensión de embeddings de nomic-embed-text
    metadata JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Crear índice para búsqueda vectorial eficiente (HNSW)
CREATE INDEX IF NOT EXISTS code_embeddings_embedding_idx
ON code_embeddings
USING hnsw (embedding vector_cosine_ops);

-- Índice para búsquedas por ruta de archivo
CREATE INDEX IF NOT EXISTS code_embeddings_file_path_idx
ON code_embeddings(file_path);

-- Índice GIN para búsquedas en metadata JSON
CREATE INDEX IF NOT EXISTS code_embeddings_metadata_idx
ON code_embeddings
USING GIN (metadata);

-- Función para actualizar timestamp automáticamente
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para actualizar timestamp
DROP TRIGGER IF EXISTS update_code_embeddings_updated_at ON code_embeddings;
CREATE TRIGGER update_code_embeddings_updated_at
BEFORE UPDATE ON code_embeddings
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();

-- Función para búsqueda semántica (768 dimensiones)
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

-- Tabla para guardar historial de búsquedas (opcional)
CREATE TABLE IF NOT EXISTS search_history (
    id SERIAL PRIMARY KEY,
    query_text TEXT NOT NULL,
    query_embedding vector(768),
    results_count INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Comentarios para documentación
COMMENT ON TABLE code_embeddings IS 'Almacena archivos TypeScript y sus embeddings vectoriales (Ollama nomic-embed-text: 768 dim)';
COMMENT ON COLUMN code_embeddings.embedding IS 'Vector de embeddings de dimensión 768 (nomic-embed-text de Ollama)';
COMMENT ON COLUMN code_embeddings.metadata IS 'Información adicional: tipo de archivo, lenguaje, número de líneas, etc.';
COMMENT ON FUNCTION search_similar_code IS 'Busca código similar usando distancia coseno sobre embeddings de 768 dimensiones';
