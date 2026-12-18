// List exactly the phrases which should be ready before a new sentence
// needs neural generation. Keep them in sync with the browser command parser.
import { phrases, everyday, moodLead } from '../web/assets/actions.js';
const repeated = Object.values(moodLead).flatMap((lead) => Object.values(phrases).map((text) => lead + text));
const all = [...new Set([...repeated, ...everyday, ...Object.values(phrases)])];
process.stdout.write(JSON.stringify(all));
