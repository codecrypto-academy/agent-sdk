import Anthropic from "@anthropic-ai/sdk";
import dotenv from "dotenv";
import * as fs from "fs";
import * as readline from "readline";

dotenv.config();

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// Tool definition for creating directories
const tools: Anthropic.Messages.Tool[] = [
  {
    name: "create_directory",
    description: "Creates a new directory with the specified name in the current working directory",
    input_schema: {
      type: "object",
      properties: {
        directory_name: {
          type: "string",
          description: "The name of the directory to create",
        },
      },
      required: ["directory_name"],
    },
  },
];

// Function to execute tools
function executeToolCall(toolName: string, toolInput: any): string {
  if (toolName === "create_directory") {
    const dirName = toolInput.directory_name;
    try {
      fs.mkdirSync(dirName, { recursive: true });
      return `Successfully created directory: ${dirName}`;
    } catch (error: any) {
      return `Error creating directory: ${error.message}`;
    }
  }
  return "Unknown tool";
}

// Function to get user input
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

async function directoryAgent() {
  console.log("Starting directory creation agent...\n");

  const messages: Anthropic.Messages.MessageParam[] = [
    {
      role: "user",
      content: "Please ask me for a directory name and then create that directory for me.",
    },
  ];

  while (true) {
    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1024,
      tools: tools,
      messages: messages,
    });

    console.log(`Stop reason: ${response.stop_reason}`);

    // Add assistant response to messages
    messages.push({
      role: "assistant",
      content: response.content,
    });

    // Process response content
    let hasToolUse = false;
    let hasQuestion = false;

    for (const block of response.content) {
      if (block.type === "text") {
        console.log(`\nAgent: ${block.text}\n`);
        if (block.text.includes("?")) {
          hasQuestion = true;
        }
      } else if (block.type === "tool_use") {
        hasToolUse = true;
        console.log(`\nUsing tool: ${block.name}`);
        console.log(`Tool input:`, block.input);

        // Execute the tool
        const toolResult = executeToolCall(block.name, block.input);
        console.log(`Tool result: ${toolResult}\n`);

        // Add tool result to conversation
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

    // If agent used a tool, continue the loop to get the next response
    if (hasToolUse) {
      continue;
    }

    // If agent is asking a question, get user input
    if (hasQuestion) {
      const userInput = await getUserInput("You: ");
      messages.push({
        role: "user",
        content: userInput,
      });
      continue;
    }

    // Otherwise, end the conversation
    break;
  }
}

directoryAgent();
