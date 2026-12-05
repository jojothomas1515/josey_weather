/* eslint-disable @typescript-eslint/no-require-imports */
const path = require("node:path");
const Module = require("node:module");

const compiledPackages = path.resolve(__dirname, "../../node_modules/next/dist/compiled");
process.env.NODE_PATH = [compiledPackages, process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
Module._initPaths();
