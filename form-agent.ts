/**
 * Agente Generador de Formularios para Next.js 14+
 * 
 * Este agente utiliza la API de Anthropic Claude para generar formularios
 * dinámicos en Next.js basados en descripciones en lenguaje natural.
 * 
 * Características:
 * - Genera componentes React con TypeScript
 * - Soporte para múltiples tipos de campos
 * - Integración con Tailwind CSS
 * - Manejo de estado y validación
 */

import Anthropic from "@anthropic-ai/sdk";
import dotenv from "dotenv";
import * as fs from "fs";
import * as readline from "readline";

// Configurar variables de entorno
dotenv.config();

// Inicializar cliente de Anthropic con la API key
const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

/**
 * Interfaz que define la estructura de un campo de formulario
 * Contiene toda la información necesaria para generar el HTML/JSX correspondiente
 */
interface FormField {
  field_type: string;      // Tipo de campo (text, email, select, etc.)
  field_name: string;      // Nombre del campo (usado como name e id)
  label: string;           // Etiqueta visible del campo
  placeholder?: string;    // Texto placeholder opcional
  required?: boolean;      // Si el campo es obligatorio
  options?: string[];      // Opciones para campos select, checkbox, radio
}

// Array global para almacenar temporalmente los campos del formulario
// Se va llenando conforme el usuario describe los campos necesarios
const formFields: FormField[] = [];

/**
 * Definición de herramientas disponibles para el agente de Claude
 * Estas herramientas permiten al agente interactuar con el sistema para crear formularios
 */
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
      required: ["form_name"],
    },
  },
];

/**
 * Genera el código completo de un componente React para Next.js
 * 
 * @param formName - Nombre del componente de formulario
 * @param fields - Array de campos del formulario
 * @param submitAction - URL opcional para el envío del formulario
 * @returns Código JSX del componente React
 */
function generateNextJsForm(
  formName: string,
  fields: FormField[],
  submitAction?: string
): string {
  // Generar el código JSX para cada campo según su tipo
  const fieldsCode = fields
    .map((field) => {
      switch (field.field_type) {
        // Campos de entrada de texto (text, email, password)
        case "text":
        case "email":
        case "password":
          return `        <div className="mb-4">
          <label htmlFor="${field.field_name}" className="block mb-2">
            ${field.label}${field.required ? " *" : ""}
          </label>
          <input
            type="${field.field_type}"
            id="${field.field_name}"
            name="${field.field_name}"
            placeholder="${field.placeholder || ""}"
            ${field.required ? "required" : ""}
            className="w-full px-3 py-2 border rounded"
          />
        </div>`;

        // Campo de texto multilínea
        case "textarea":
          return `        <div className="mb-4">
          <label htmlFor="${field.field_name}" className="block mb-2">
            ${field.label}${field.required ? " *" : ""}
          </label>
          <textarea
            id="${field.field_name}"
            name="${field.field_name}"
            placeholder="${field.placeholder || ""}"
            ${field.required ? "required" : ""}
            className="w-full px-3 py-2 border rounded"
            rows={4}
          />
        </div>`;

        // Campo de selección desplegable
        case "select":
          return `        <div className="mb-4">
          <label htmlFor="${field.field_name}" className="block mb-2">
            ${field.label}${field.required ? " *" : ""}
          </label>
          <select
            id="${field.field_name}"
            name="${field.field_name}"
            ${field.required ? "required" : ""}
            className="w-full px-3 py-2 border rounded"
          >
            <option value="">Selecciona una opción</option>
            ${field.options?.map((opt) => `<option value="${opt}">${opt}</option>`).join("\n            ")}
          </select>
        </div>`;

        // Campos de casillas de verificación (múltiple selección)
        case "checkbox":
          return `        <div className="mb-4">
          <label className="block mb-2">${field.label}${field.required ? " *" : ""}</label>
          ${field.options
            ?.map(
              (opt, idx) => `<div className="flex items-center mb-2">
            <input
              type="checkbox"
              id="${field.field_name}_${idx}"
              name="${field.field_name}"
              value="${opt}"
              className="mr-2"
            />
            <label htmlFor="${field.field_name}_${idx}">${opt}</label>
          </div>`
            )
            .join("\n          ")}
        </div>`;

        // Campos de botones de radio (selección única)
        case "radio":
          return `        <div className="mb-4">
          <label className="block mb-2">${field.label}${field.required ? " *" : ""}</label>
          ${field.options
            ?.map(
              (opt, idx) => `<div className="flex items-center mb-2">
            <input
              type="radio"
              id="${field.field_name}_${idx}"
              name="${field.field_name}"
              value="${opt}"
              ${field.required ? "required" : ""}
              className="mr-2"
            />
            <label htmlFor="${field.field_name}_${idx}">${opt}</label>
          </div>`
            )
            .join("\n          ")}
        </div>`;

        // Tipo de campo no reconocido
        default:
          return "";
      }
    })
    .join("\n");

  // Retornar el código completo del componente React
  return `'use client';

import { FormEvent } from 'react';

export default function ${formName}() {
  // Función para manejar el envío del formulario
  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);

    ${
      submitAction
        ? `
    // Enviar datos a un endpoint específico
    const response = await fetch('${submitAction}', {
      method: 'POST',
      body: formData,
    });

    if (response.ok) {
      console.log('Formulario enviado exitosamente');
      // Aquí puedes agregar lógica adicional como mostrar un mensaje de éxito
    } else {
      console.error('Error al enviar el formulario');
    }
    `
        : `// Solo mostrar los datos en consola (modo desarrollo)
    console.log('Datos del formulario:', Object.fromEntries(formData));`
    }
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

/**
 * Ejecuta las herramientas llamadas por el agente de Claude
 * 
 * @param toolName - Nombre de la herramienta a ejecutar
 * @param toolInput - Parámetros de entrada para la herramienta
 * @returns Resultado de la ejecución de la herramienta
 */
function executeToolCall(toolName: string, toolInput: any): string {
  // Crear un nuevo campo de formulario
  if (toolName === "create_form_field") {
    formFields.push(toolInput as FormField);
    console.log(`✓ Campo agregado: ${toolInput.field_name} (${toolInput.field_type})`);
    return `Campo ${toolInput.field_name} agregado correctamente`;
  }

  // Generar el formulario completo
  if (toolName === "generate_form") {
    const formCode = generateNextJsForm(
      toolInput.form_name,
      formFields,
      toolInput.submit_action
    );

    // Crear directorio components si no existe
    if (!fs.existsSync("./components")) {
      fs.mkdirSync("./components", { recursive: true });
    }

    // Guardar el archivo del componente
    const fileName = `./components/${toolInput.form_name}.tsx`;
    fs.writeFileSync(fileName, formCode);

    console.log(`\n✓ Formulario generado exitosamente: ${fileName}`);
    console.log(`✓ Total de campos: ${formFields.length}`);

    return `Formulario ${toolInput.form_name} generado exitosamente en ${fileName}`;
  }

  return "Herramienta desconocida";
}

/**
 * Obtiene entrada del usuario desde la línea de comandos
 * 
 * @param prompt - Mensaje a mostrar al usuario
 * @returns Promise que resuelve con la respuesta del usuario
 */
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

/**
 * Función principal del agente generador de formularios
 * Maneja la conversación con Claude y la ejecución de herramientas
 */
async function formGeneratorAgent() {
  console.log("🚀 Iniciando Agente Generador de Formularios para Next.js 14+\n");
  console.log("Describe el formulario que necesitas crear...\n");

  // Obtener la descripción inicial del usuario
  const userRequest = await getUserInput("Tú: ");

  // Inicializar el array de mensajes para la conversación con Claude
  const messages: Anthropic.Messages.MessageParam[] = [
    {
      role: "user",
      content: userRequest,
    }, 
  ];

  // Loop principal de conversación
  while (true) {
    // Enviar mensaje a Claude y obtener respuesta
    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4096,
      tools: tools,
      messages: messages,
    });

    // Agregar respuesta del asistente a los mensajes
    messages.push({
      role: "assistant",
      content: response.content,
    });

    // Procesar contenido de la respuesta
    let hasToolUse = false;  // Indica si se usó alguna herramienta
    let hasQuestion = false; // Indica si el agente hizo una pregunta

    for (const block of response.content) {
      if (block.type === "text") {
        // Mostrar texto del agente
        console.log(`\nAgente: ${block.text}\n`);
        if (block.text.includes("?")) {
          hasQuestion = true;
        }
      } else if (block.type === "tool_use") {
        // Ejecutar herramienta llamada por Claude
        hasToolUse = true;
        console.log(`\n🔧 Usando herramienta: ${block.name}`);

        // Ejecutar la herramienta
        const toolResult = executeToolCall(block.name, block.input);

        // Agregar resultado de la herramienta a la conversación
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

    // Si el agente usó una herramienta, continuar el loop para procesar el resultado
    if (hasToolUse) {
      continue;
    }

    // Si el agente está haciendo una pregunta, obtener entrada del usuario
    if (hasQuestion) {
      const userInput = await getUserInput("Tú: ");
      messages.push({
        role: "user",
        content: userInput,
      });
      continue;
    }

    // Si no hay herramientas ni preguntas, terminar la conversación
    break;
  }

  console.log("\n✅ Proceso completado!");
}

// Ejecutar el agente principal
formGeneratorAgent().catch((error) => {
  console.error("Error:", error);
  process.exit(1);
});
