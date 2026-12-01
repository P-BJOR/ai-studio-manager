// Stand-in for the Claude Code CLI in tests: reads the order from stdin and prints `stream-json`.
// Usage: node fake-claude.mjs <ok|slow|fail> ...claude arguments
const [mode, ...args] = process.argv.slice(2);
let order = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (order += c));
process.stdin.on('end', () => {
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  out({ type: 'system', subtype: 'init', session_id: 'fake-session-1', model: 'fake-model' });
  if (mode === 'slow') {
    setTimeout(() => process.exit(0), 60_000);
    return;
  }
  if (mode === 'fail') {
    process.stderr.write('something broke\n');
    process.exit(3);
  }
  out({ type: 'assistant', message: { content: [{ type: 'text', text: `Order: ${order} | args: ${args.join(' ')} | api_key=sk-abcdefghijklmnopqrstuvwx` }, { type: 'tool_use', name: 'Read', input: { file_path: 'Assets/Scripts/Player.cs' } }] } });
  out({ type: 'user', message: { content: [{ type: 'tool_result', content: 'class Player {}', is_error: false }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: 'Plan: refactor Player.', num_turns: 2, session_id: 'fake-session-1' });
  process.exit(0);
});
