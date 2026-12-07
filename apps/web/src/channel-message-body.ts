/** The body of a reply the shop sends to a customer over a connected channel. */
export function channelMessageBody(input: {
  conversationId: string;
  provider: string | undefined;
  emailSubject: string | undefined;
  replyToMessageId: string | null;
  emailInvoiceId: string | undefined;
  text: string;
  clientMessageId: string;
}): Record<string, unknown> {
  const email = input.provider === "email";
  return {
    conversationId: input.conversationId,
    ...(input.provider === undefined ? {} : { provider: input.provider }),
    ...(email && input.emailSubject !== undefined ? { subject: input.emailSubject } : {}),
    ...(email && input.replyToMessageId !== null
      ? { replyToMessageId: input.replyToMessageId }
      : {}),
    ...(email && input.emailInvoiceId !== undefined
      ? { attachments: [{ resourceType: "invoice", resourceId: input.emailInvoiceId }] }
      : {}),
    text: input.text,
    // The same key on every attempt, so a retried send is never delivered twice.
    idempotencyKey: `web-channel:${input.clientMessageId}`
  };
}
