// Both OpenAI's Responses events and EHIS translation updates carry one JSON value per line.
// Network chunks can split a line or even a UTF-8 character.
export async function* jsonLines(body, prefix = '') {
  let pending = '';
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (!line.startsWith(prefix)) continue;
      const value = line.slice(prefix.length).trim();
      if (value && value !== '[DONE]') yield JSON.parse(value);
    }
  }
  if (pending.trim() && pending.startsWith(prefix)) yield JSON.parse(pending.slice(prefix.length));
}
