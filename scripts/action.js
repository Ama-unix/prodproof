// Entry point of the composite GitHub Action (see action.yml).
import { runAction } from '../src/action.js';

process.exitCode = runAction(process.env);
