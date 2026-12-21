import { handle } from './app.mjs';

export const handler = async (event) => {
  try {
    return await handle(event);
  } catch (err) {
    console.error(JSON.stringify({ msg: 'request failed', error: err?.name, detail: err?.message }));
    return { statusCode: 500, headers: { 'content-type': 'text/plain' }, body: 'Something went wrong. Please try again.' };
  }
};
