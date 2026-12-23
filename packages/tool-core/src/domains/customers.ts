import type { RuntimeToolDefinition, RuntimeToolName } from "../contracts/runtime.js";

export const customersRuntimeTools = {
  "customer.create": {
    name: "customer.create",
    hub: { module: "customers", label: { en: "Add a customer", sw: "Ongeza mteja" } },
    description: "Create a new customer record.",
    risk: "high",
    requiresConfirmation: true,
    readOnly: false,
    requiredPermission: "customer:write",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", required: true, description: "Customer name." },
        phone: { type: "string", description: "Customer phone number, if mentioned." }
      }
    },
    mcpExposable: false
  },
  "customer.update": {
    name: "customer.update",
    hub: { module: "customers", label: { en: "Edit a customer", sw: "Hariri mteja" } },
    description: "Update an existing customer's details.",
    risk: "high",
    requiresConfirmation: true,
    readOnly: false,
    requiredPermission: "customer:write",
    inputSchema: {
      type: "object",
      properties: {
        customerName: { type: "string", required: true, description: "Customer to update." },
        customerId: {
          type: "string",
          description:
            "Id of the customer to update, when known. Takes precedence over customerName."
        },
        name: { type: "string", description: "New name, if renaming." },
        phone: { type: "string", description: "New phone number, if changing." },
        email: { type: "string", description: "New email address, if changing." },
        notes: { type: "string", description: "New notes, if changing." }
      }
    },
    mcpExposable: false
  }
} satisfies Partial<Record<RuntimeToolName, RuntimeToolDefinition>>;
