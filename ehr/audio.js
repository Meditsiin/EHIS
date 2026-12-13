// Recorded audio as base64, for the JSON body of ai/transcribe and ai/interpret (server/ehr-ai.mjs).
export const audioBase64 = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
