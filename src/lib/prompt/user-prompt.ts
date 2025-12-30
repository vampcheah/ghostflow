/**
 * User Prompt Template
 */
export const userPromptTemplate = `## Page Information

Title: {{title}}
URL: {{url}}

## Page Structure (Accessibility Tree)

{{pageStructure}}

## User Requirements

{{requirement}}

Please generate a test plan JSON based on the role and name in the Accessibility Tree.
`;
