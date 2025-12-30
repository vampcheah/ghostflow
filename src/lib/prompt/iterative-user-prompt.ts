/**
 * Iterative User Prompt Template
 * User prompt for single-step planning mode
 */
export const iterativeUserPromptTemplate = `## User Requirements

{{requirement}}

## Completed Steps

{{history}}

## Current Page Status

Title: {{title}}
URL: {{url}}

### Accessibility Tree

{{pageStructure}}

---

## Please complete the following two tasks

### Task 1: Verify Current Page Status
First, judge if the current page is in the expected correct state:
- After the last operation, did the page change as expected?
- Is the current page the correct page needed for the next operation?
- Are there any error messages, abnormal popups, or unexpected states?
- **Exact Match Check**: If performing a select/click operation, confirm the target element **exactly matches** the user requirement (e.g., if "1-1" is required, "0-1" cannot be selected).

### Task 2: Plan Next Operation
Based on page verification results, decide what action should be performed next:
- If page state is correct: Continue with the next step in the task flow.
- If page state is incorrect: Take corrective measures (e.g., retry, go back, wait, etc.).
- If task is completed: Return done: true
`;
