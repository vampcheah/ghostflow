import { Command } from 'commander';
import chalk from 'chalk';
import { Orchestrator } from './orchestrator.js';

import { createConfigFromCLI } from './config-factory.js';

const program = new Command();

program
  .name('ghostflow')
  .description('GhostFlow: A ghost user that runs real user flows to validate your website.')
  .version('0.0.1');

program
  .command('run')
  .description('Run a user flow test on a target URL')
  .requiredOption('-u, --url <url>', 'The target URL to test')
  .requiredOption('-p, --prompt <prompt>', 'The user flow requirement/prompt')
  .option('-m, --model <model>', 'LLM model to use')
  .option('--headless', 'Run browser in headless mode', true)
  .option('--no-headless', 'Run browser in headed mode')
  .action(async (options) => {
    console.log(chalk.white(`\n👻 GhostFlow is starting...`));
    
    const { orchestratorConfig } = createConfigFromCLI({
      url: options.url,
      prompt: options.prompt,
      model: options.model,
      headless: options.headless
    });

    console.log(chalk.cyan(`Target URL: `) + orchestratorConfig.url);
    console.log(chalk.cyan(`Requirement: `) + orchestratorConfig.prompt);
    console.log(chalk.cyan(`Model: `) + orchestratorConfig.model);
    console.log(chalk.cyan(`Headless: `) + orchestratorConfig.headless);
    console.log(chalk.gray('------------------------------------------'));

    const orchestrator = new Orchestrator(orchestratorConfig);

    try {
      await orchestrator.start();
      console.log(chalk.green('\n✅ Test completed successfully!'));
    } catch (error) {
      console.error(chalk.red('\n❌ Test failed:'), error);
      process.exit(1);
    }
  });

program.parse(process.argv);
