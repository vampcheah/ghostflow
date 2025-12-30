/**
 * Summary User Prompt Template
 */
export const summaryUserPromptTemplate = `Please generate a concise test report summary based on the following test execution results:

## Test Plan
- Name: {{name}}
- Description: {{description}}
- Total Steps: {{totalSteps}}

## Execution Statistics
- Start Time: {{startTime}}
- End Time: {{endTime}}
- Total Duration: {{totalDuration}}ms
- Success: {{successCount}} steps
- Failed: {{failedCount}} steps
- Skipped: {{skippedCount}} steps

## Step Details
{{stepsDetail}}

Please generate a concise test report summary (about 100-200 words), including:
1. Overall test result (Pass/Fail)
2. Key findings or issues
3. Suggestions (if any)
4. **Root Cause Analysis**: If the test failed, please speculate whether it was a page bug, selector failure, or logic error.

Output the summary text directly, do not use JSON format.`;
