// S3: the button that adds a file's values to a choice column, and the admin's message it becomes.
export const addChoicesLabel = (column: string, values: string[]) => `Add ${values.map((v) => `“${v}”`).join(", ")} to ${column}`;
