#!/usr/bin/env node
import { Command } from "commander";
import { createRequire } from "module";
import OpenAI from "openai";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const pkg = require("../package.json");

function fail(msg, code = 1) {
  console.error(`pop-img: ${msg}`);
  process.exit(code);
}

function inferFormatFromPath(outPath) {
  const ext = path.extname(outPath).toLowerCase();
  if (ext === ".png") return "png";
  if (ext === ".jpg" || ext === ".jpeg") return "jpeg";
  if (ext === ".webp") return "webp";
  return null;
}

function ensureDirForFile(filePath) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
}

function stripQuietArgs(argv) {
  return argv.filter((arg) => arg !== "-q" && arg !== "--quiet");
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getDefaultGenerationOptions() {
  return {
    model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-1",
    size: "1024x1024",
    quality: "auto",
    background: "opaque"
  };
}

function validateGenerationOptions(generation, context = "") {
  const format = inferFormatFromPath(generation.output);
  if (!format) {
    fail(
      `${context}unsupported output extension for "${generation.output}". Use .png, .jpg/.jpeg, or .webp`
    );
  }

  const allowedSizes = new Set(["256x256", "512x512", "1024x1024"]);
  if (!allowedSizes.has(generation.size)) {
    fail(
      `${context}invalid --size "${generation.size}". Use 256x256, 512x512, or 1024x1024`
    );
  }

  const allowedQuality = new Set(["low", "medium", "high", "auto"]);
  if (!allowedQuality.has(generation.quality)) {
    fail(
      `${context}invalid --quality "${generation.quality}". Use low, medium, high, or auto`
    );
  }

  const allowedBg = new Set(["opaque", "transparent"]);
  if (!allowedBg.has(generation.background)) {
    fail(
      `${context}invalid --background "${generation.background}". Use opaque or transparent`
    );
  }

  return {
    ...generation,
    format
  };
}

function startBackground(argsToReplay, message) {
  const scriptPath = fileURLToPath(import.meta.url);
  const childArgs = [scriptPath, ...stripQuietArgs(argsToReplay)];
  const child = spawn(process.execPath, childArgs, {
    cwd: process.cwd(),
    env: process.env,
    detached: true,
    stdio: "ignore"
  });
  child.unref();
  process.stdout.write(`${message}\n`);
}

async function downloadToFile(url, outPath) {
  const res = await fetch(url);
  if (!res.ok) {
    fail(`failed to download image: ${res.status} ${res.statusText}`);
  }
  const arrayBuffer = await res.arrayBuffer();
  fs.writeFileSync(outPath, Buffer.from(arrayBuffer));
}

async function generateOne(openai, generation) {
  ensureDirForFile(generation.output);

  let result;
  try {
    result = await openai.images.generate({
      model: generation.model,
      prompt: generation.prompt,
      size: generation.size,
      quality: generation.quality,
      background: generation.background,
      output_format: generation.format
    });
  } catch (err) {
    const msg =
      (err && err.message) ||
      (err && err.toString && err.toString()) ||
      "unknown error calling OpenAI Images API";
    fail(msg);
  }

  const data = result?.data?.[0];
  const b64 = data?.b64_json;

  if (!b64) {
    const url = data?.url;
    if (url) {
      await downloadToFile(url, generation.output);
      process.stdout.write(generation.output + "\n");
      return;
    }
    fail("API response missing image data (b64_json)");
  }

  const buffer = Buffer.from(b64, "base64");
  fs.writeFileSync(generation.output, buffer);

  process.stdout.write(generation.output + "\n");
}

function parseBatchEntries(inputPath) {
  let raw;
  try {
    raw = fs.readFileSync(inputPath, "utf8");
  } catch (err) {
    fail(`failed to read batch file "${inputPath}": ${err.message}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    fail(`batch file "${inputPath}" contains invalid JSON: ${err.message}`);
  }

  if (!Array.isArray(parsed)) {
    fail(`batch file "${inputPath}" must contain a JSON array`);
  }

  const allowedOptionKeys = new Set(["model", "size", "quality", "background"]);
  const defaults = getDefaultGenerationOptions();

  return parsed.map((entry, index) => {
    const context = `batch item ${index}: `;

    if (!isPlainObject(entry)) {
      fail(`${context}must be an object`);
    }

    if (typeof entry.path !== "string" || !entry.path.trim()) {
      fail(`${context}missing required "path"`);
    }

    const rawPrompt =
      typeof entry.prompt === "string"
        ? entry.prompt
        : typeof entry.promp === "string"
          ? entry.promp
          : "";
    if (!rawPrompt.trim()) {
      fail(`${context}missing required "promp"`);
    }

    if (entry.options !== undefined && !isPlainObject(entry.options)) {
      fail(`${context}"options" must be an object`);
    }

    const optionOverrides = entry.options || {};
    for (const key of Object.keys(optionOverrides)) {
      if (!allowedOptionKeys.has(key)) {
        fail(`${context}unsupported option "${key}"`);
      }
    }

    return validateGenerationOptions(
      {
        prompt: rawPrompt.trim(),
        output: path.resolve(process.cwd(), entry.path),
        ...defaults,
        ...optionOverrides
      },
      context
    );
  });
}

async function runSingle(promptParts, opts) {
  const prompt = promptParts.join(" ").trim();
  if (!opts.output) fail("missing required option '--output <path>'");
  if (!prompt) fail("missing prompt");
  if (opts.quiet && opts.dryRun) {
    fail("cannot use --quiet with --dry-run");
  }
  if (!process.env.OPENAI_API_KEY) {
    fail("OPENAI_API_KEY is not set in environment");
  }

  const generation = validateGenerationOptions({
    prompt,
    output: path.resolve(process.cwd(), opts.output),
    model: opts.model,
    size: opts.size,
    quality: opts.quality,
    background: opts.background
  });

  if (fs.existsSync(generation.output) && !opts.overwrite) {
    fail(`output file already exists: ${generation.output} (use --overwrite)`);
  }

  if (opts.quiet) {
    startBackground(
      process.argv.slice(2),
      `generation started in background: ${generation.output}`
    );
    return;
  }

  if (opts.dryRun) {
    console.log(JSON.stringify(generation, null, 2));
    return;
  }

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  await generateOne(openai, generation);
}

async function runBatch(input, opts) {
  const inputPath = path.resolve(process.cwd(), input);
  if (!process.env.OPENAI_API_KEY) {
    fail("OPENAI_API_KEY is not set in environment");
  }
  const entries = parseBatchEntries(inputPath);

  if (opts.quiet) {
    startBackground(
      process.argv.slice(2),
      `batch generation started in background: ${inputPath}`
    );
    return;
  }

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  for (const entry of entries) {
    if (fs.existsSync(entry.output) && !opts.overwrite) {
      process.stdout.write(`skip existing: ${entry.output}\n`);
      continue;
    }
    await generateOne(openai, entry);
  }
}

function getBatchFormatHelp() {
  return `
Batch file format:
  [
    {
      "path": "./images/hero.png",
      "prompt": "A cinematic mountain sunrise",
      "options": {
        "size": "1024x1024",
        "quality": "high",
        "background": "opaque",
        "model": "gpt-image-1"
      }
    }
  ]

Each item must include "path" and "prompt" (legacy "promp" is also accepted).
Additional top-level fields are allowed and ignored.`;
}

function createSingleProgram() {
  const defaults = getDefaultGenerationOptions();
  const program = new Command();

  program
    .name("pop-img")
    .version(pkg.version, "-v, --version", "Output the version")
    .description(
      'Generate an image via OpenAI. Example: pop-img -o out.png "A cute robot"'
    )
    .argument("<prompt...>", "Text prompt for the image")
    .option("-o, --output <path>", "Output file path (png/jpg/webp)")
    .option("-m, --model <name>", "Image model", defaults.model)
    .option(
      "-s, --size <size>",
      "Image size: 256x256 | 512x512 | 1024x1024",
      defaults.size
    )
    .option(
      "-Q, --quality <quality>",
      "Quality: low | medium | high | auto",
      defaults.quality
    )
    .option(
      "-q, --quiet",
      "Run generation in background and return immediately",
      false
    )
    .option(
      "--background <bg>",
      "Background: opaque | transparent (png/webp recommended)",
      defaults.background
    )
    .option("--overwrite", "Overwrite output file if it exists", false)
    .option("--dry-run", "Print resolved options, don't call the API", false)
    .addHelpText(
      "after",
      `
Commands:
  batch [options] <input>  Generate images from a JSON array batch file

Run "pop-img batch --help" for batch usage and format.`
    )
    .action(runSingle);

  return program;
}

function createBatchProgram() {
  const program = new Command();

  program
    .name("pop-img batch")
    .description("Generate images from a JSON array batch file")
    .argument("<input>", "Path to JSON file describing batch items")
    .option(
      "-q, --quiet",
      "Run batch generation in background and return immediately",
      false
    )
    .option(
      "--overwrite",
      "Regenerate images even when output files already exist",
      false
    )
    .addHelpText("after", getBatchFormatHelp())
    .action(runBatch);

  return program;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === "batch") {
    const batchProgram = createBatchProgram();
    await batchProgram.parseAsync([
      process.argv[0],
      process.argv[1],
      ...argv.slice(1)
    ]);
    return;
  }

  const singleProgram = createSingleProgram();
  await singleProgram.parseAsync(process.argv);
}

main().catch((e) => {
  const msg = e?.message || String(e);
  console.error(`pop-img: unexpected error: ${msg}`);
  process.exit(1);
});
