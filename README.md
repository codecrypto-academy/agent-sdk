# Agent SDK - Generación de Formularios en Next.js 14+

## Estructura para generar formularios dinámicos con Anthropic Agent SDK

### 1. Instalación de dependencias

```bash
npm install @anthropic-ai/sdk
npm install dotenv
```

### 2. Configuración del entorno

Crea un archivo `.env` con tu API key:

```env
ANTHROPIC_API_KEY=tu_api_key_aqui
```




### 3. Definición de herramientas (tools)

Define las herramientas que el agente usará para generar formularios:

```typescript
const tools: Anthropic.Messages.Tool[] = [
  {
    name: "create_form_field",
    description: "Crea un campo de formulario con las especificaciones proporcionadas",
    input_schema: {
      type: "object",
      properties: {
        field_type: {
          type: "string",
          enum: ["text", "email", "password", "textarea", "select", "checkbox", "radio"],
          description: "Tipo de campo del formulario",
        },
        field_name: {
          type: "string",
          description: "Nombre del campo (será usado como name e id)",
        },
        label: {
          type: "string",
          description: "Etiqueta visible del campo",
        },
        placeholder: {
          type: "string",
          description: "Texto placeholder del campo",
        },
        required: {
          type: "boolean",
          description: "Si el campo es obligatorio",
        },
        options: {
          type: "array",
          items: { type: "string" },
          description: "Opciones para campos select, checkbox o radio",
        },
      },
      required: ["field_type", "field_name", "label"],
    },
  },
  {
    name: "generate_form",
    description: "Genera el código completo del formulario en Next.js con todos los campos definidos",
    input_schema: {
      type: "object",
      properties: {
        form_name: {
          type: "string",
          description: "Nombre del componente de formulario",
        },
        fields: {
          type: "array",
          description: "Array de campos del formulario",
        },
        submit_action: {
          type: "string",
          description: "Acción al enviar el formulario (ej: '/api/submit')",
        },
      },
      required: ["form_name", "fields"],
    },
  },
];
```

### 4. Implementación de las funciones de herramientas

```typescript
interface FormField {
  field_type: string;
  field_name: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  options?: string[];
}

const formFields: FormField[] = [];

function executeToolCall(toolName: string, toolInput: any): string {
  if (toolName === "create_form_field") {
    formFields.push(toolInput as FormField);
    return `Campo ${toolInput.field_name} agregado correctamente`;
  }

  if (toolName === "generate_form") {
    const formCode = generateNextJsForm(
      toolInput.form_name,
      formFields,
      toolInput.submit_action
    );

    // Guardar el archivo del componente
    fs.writeFileSync(
      `./components/${toolInput.form_name}.tsx`,
      formCode
    );

    return `Formulario ${toolInput.form_name} generado exitosamente`;
  }

  return "Herramienta desconocida";
}
```

### 5. Generador de código Next.js

```typescript
function generateNextJsForm(
  formName: string,
  fields: FormField[],
  submitAction?: string
): string {
  const fieldsCode = fields.map(field => {
    switch (field.field_type) {
      case "text":
      case "email":
      case "password":
        return `
        <div className="mb-4">
          <label htmlFor="${field.field_name}" className="block mb-2">
            ${field.label}${field.required ? ' *' : ''}
          </label>
          <input
            type="${field.field_type}"
            id="${field.field_name}"
            name="${field.field_name}"
            placeholder="${field.placeholder || ''}"
            ${field.required ? 'required' : ''}
            className="w-full px-3 py-2 border rounded"
          />
        </div>`;

      case "textarea":
        return `
        <div className="mb-4">
          <label htmlFor="${field.field_name}" className="block mb-2">
            ${field.label}${field.required ? ' *' : ''}
          </label>
          <textarea
            id="${field.field_name}"
            name="${field.field_name}"
            placeholder="${field.placeholder || ''}"
            ${field.required ? 'required' : ''}
            className="w-full px-3 py-2 border rounded"
          />
        </div>`;

      case "select":
        return `
        <div className="mb-4">
          <label htmlFor="${field.field_name}" className="block mb-2">
            ${field.label}${field.required ? ' *' : ''}
          </label>
          <select
            id="${field.field_name}"
            name="${field.field_name}"
            ${field.required ? 'required' : ''}
            className="w-full px-3 py-2 border rounded"
          >
            <option value="">Selecciona una opción</option>
            ${field.options?.map(opt => `<option value="${opt}">${opt}</option>`).join('\n            ')}
          </select>
        </div>`;

      default:
        return '';
    }
  }).join('\n');

  return `'use client';

import { FormEvent } from 'react';

export default function ${formName}() {
  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);

    ${submitAction ? `
    const response = await fetch('${submitAction}', {
      method: 'POST',
      body: formData,
    });

    if (response.ok) {
      console.log('Formulario enviado exitosamente');
    }
    ` : `console.log('Datos del formulario:', Object.fromEntries(formData));`}
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-md mx-auto p-6">
      <h2 className="text-2xl font-bold mb-6">${formName}</h2>
      ${fieldsCode}
      <button
        type="submit"
        className="w-full bg-blue-500 text-white py-2 px-4 rounded hover:bg-blue-600"
      >
        Enviar
      </button>
    </form>
  );
}
`;
}
```

### 6. Loop principal del agente

```typescript
async function formGeneratorAgent() {
  const messages: Anthropic.Messages.MessageParam[] = [
    {
      role: "user",
      content: "Necesito crear un formulario de contacto con nombre, email y mensaje",
    },
  ];

  while (true) {
    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4096,
      tools: tools,
      messages: messages,
    });

    messages.push({
      role: "assistant",
      content: response.content,
    });

    let hasToolUse = false;

    for (const block of response.content) {
      if (block.type === "text") {
        console.log(`\nAgent: ${block.text}\n`);
      } else if (block.type === "tool_use") {
        hasToolUse = true;
        const toolResult = executeToolCall(block.name, block.input);

        messages.push({
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: block.id,
              content: toolResult,
            },
          ],
        });
      }
    }

    if (!hasToolUse && response.stop_reason === "end_turn") {
      break;
    }
  }
}
```

### 7. Uso en Next.js 14+ (App Router)

Una vez generado el componente, impórtalo en tu página:

```typescript
// app/page.tsx
import ContactForm from '@/components/ContactForm';

export default function Home() {
  return (
    <main className="min-h-screen p-8">
      <ContactForm />
    </main>
  );
}
```

### 8. Ejemplo de uso completo

```typescript
// Ejecuta el agente
formGeneratorAgent();

// El agente interpretará tu solicitud y generará automáticamente:
// - Los campos necesarios (nombre, email, mensaje)
// - El componente completo de Next.js
// - Las validaciones apropiadas
// - El código de envío del formulario
```

## Ventajas de usar Agent SDK

- **Generación automática**: El agente interpreta lenguaje natural y genera código
- **Validación inteligente**: Determina automáticamente tipos de campos y validaciones
- **Código limpio**: Genera componentes siguiendo las mejores prácticas de Next.js 14+
- **Extensible**: Fácil de agregar nuevos tipos de campos y funcionalidades
- **Interactive**: Puede hacer preguntas para aclarar requisitos


```sh
docker run --name my-postgres -e POSTGRES_PASSWORD=mi_contraseña -p 5432:5432 -d pgvector/pgvector:0.8.1-pg18-trixie 
```