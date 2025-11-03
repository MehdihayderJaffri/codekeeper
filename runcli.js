async function run_cli(command) {
  console.log(`Running CLI: ${command}`);
//   const BLACKLIST = ['rm ', 'sudo ', 'dd ', 'mkfs'];
//   if (BLACKLIST.some(b => command.includes(b))) return 'Blocked: Dangerous command';
  try {
    const { stdout, stderr } = await execAsync(command, { timeout: 30000 }); // 30s timeout
    return `STDOUT:\n${stdout}\nSTDERR:\n${stderr}`;
  } catch (e) {
    return `Error: ${e.message}\n${e.stderr || ''}`;
  }
}



//(async () => {
    const command = `sf org login web`;
    await run_cli(command);
// });

