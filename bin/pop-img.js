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

async function downloadToFile(url, outPath) {
  const res = await fetch(url);
  if (!res.ok) {
    fail(`failed to download image: ${res.status} ${res.statusText}`);
  }
  const arrayBuffer = await res.arrayBuffer();
  fs.writeFileSync(outPath, Buffer.from(arrayBuffer));
}

async function main() {
  const program = new Command();

  program
    .name("pop-img")
    .version(pkg.version, "-v, --version", "Output the version")
    .description(
      'Generate an image via OpenAI. Example: pop-img -o out.png "A cute robot"'
    )
    .argument("<prompt...>", "Text prompt for the image")
    .requiredOption("-o, --output <path>", "Output file path (png/jpg/webp)")
    .option(
      "-m, --model <name>",
      "Image model",
      process.env.OPENAI_IMAGE_MODEL || "gpt-image-1"
    )
    .option(
      "-s, --size <size>",
      "Image size: 256x256 | 512x512 | 1024x1024",
      "1024x1024"
    )
    .option(
      "-Q, --quality <quality>",
      "Quality: low | medium | high | auto",
      "auto"
    )
    .option(
      "-q, --quiet",
      "Run generation in background and return immediately",
      false
    )
    .option(
      "--background <bg>",
      "Background: opaque | transparent (png/webp recommended)",
      "opaque"
    )
    .option("--overwrite", "Overwrite output file if it exists", false)
    .option("--dry-run", "Print resolved options, don't call the API", false)
    .parse(process.argv);

  const opts = program.opts();
  const prompt = program.args.join(" ").trim();
  const outPath = path.resolve(process.cwd(), opts.output);

  if (!prompt) fail("missing prompt");
  if (opts.quiet && opts.dryRun) {
    fail("cannot use --quiet with --dry-run");
  }
  if (!process.env.OPENAI_API_KEY) {
    fail("OPENAI_API_KEY is not set in environment");
  }

  const format = inferFormatFromPath(outPath);
  if (!format) {
    fail(
      `unsupported output extension for "${outPath}". Use .png, .jpg/.jpeg, or .webp`
    );
  }

  const allowedSizes = new Set(["256x256", "512x512", "1024x1024"]);
  if (!allowedSizes.has(opts.size)) {
    fail(`invalid --size "${opts.size}". Use 256x256, 512x512, or 1024x1024`);
  }

  const allowedQuality = new Set(["low", "medium", "high", "auto"]);
  if (!allowedQuality.has(opts.quality)) {
    fail(
      `invalid --quality "${opts.quality}". Use low, medium, high, or auto`
    );
  }

  const allowedBg = new Set(["opaque", "transparent"]);
  if (!allowedBg.has(opts.background)) {
    fail(`invalid --background "${opts.background}". Use opaque or transparent`);
  }

  if (fs.existsSync(outPath) && !opts.overwrite) {
    fail(`output file already exists: ${outPath} (use --overwrite)`);
  }

  if (opts.quiet) {
    const scriptPath = fileURLToPath(import.meta.url);
    const childArgs = [scriptPath, ...stripQuietArgs(process.argv.slice(2))];
    const child = spawn(process.execPath, childArgs, {
      cwd: process.cwd(),
      env: process.env,
      detached: true,
      stdio: "ignore"
    });
    child.unref();
    process.stdout.write(`generation started in background: ${outPath}\n`);
    return;
  }

  ensureDirForFile(outPath);

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          prompt,
          output: outPath,
          model: opts.model,
          size: opts.size,
          quality: opts.quality,
          background: opts.background,
          format
        },
        null,
        2
      )
    );
    return;
  }

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  let result;
  try {
    result = await openai.images.generate({
      model: opts.model,
      prompt,
      size: opts.size,
      quality: opts.quality,
      background: opts.background,
      output_format: format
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
      await downloadToFile(url, outPath);
      process.stdout.write(outPath + "\n");
      return;
    }
    fail("API response missing image data (b64_json)");
  }

  const buffer = Buffer.from(b64, "base64");
  fs.writeFileSync(outPath, buffer);

  process.stdout.write(outPath + "\n");
}

main().catch((e) => {
  const msg = e?.message || String(e);
  console.error(`pop-img: unexpected error: ${msg}`);
  process.exit(1);
});
