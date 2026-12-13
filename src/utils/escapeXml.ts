/** XML predefined entities. */
const XML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

/** Escapes text for use as XML element content or an attribute value. */
export const escapeXml = (value: string) =>
  value.replace(/[&<>"']/g, char => XML_ENTITIES[char]);
