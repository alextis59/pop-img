# pop-img

Generate an image from a prompt using the OpenAI Images API.

## Install (global)

```bash
npm install -g pop-img
```

## Usage

```bash
export OPENAI_API_KEY="..."
pop-img -o ./out.png "A cute robot barista, watercolor, soft lighting"
```

Print-only (no API call):

```bash
pop-img -o ./out.webp --dry-run "A futuristic dashboard UI"
```

Overwrite existing file:

```bash
pop-img -o ./assets/hero.png --overwrite "Cyberpunk city skyline at night"
```

Run in background and return immediately:

```bash
pop-img -q -o ./assets/hero.png "Cyberpunk city skyline at night"
```

Batch from JSON:

```bash
pop-img batch ./input.json
```

## Options

- `-o, --output <path>` Output file path: .png, .jpg/.jpeg, .webp (required for single-image mode)
- `-m, --model <name>` Image model (default: gpt-image-1 or `$OPENAI_IMAGE_MODEL`)
- `-s, --size <size>` 256x256 | 512x512 | 1024x1024 (default: 1024x1024)
- `-Q, --quality <quality>` low | medium | high | auto (default: auto)
- `-q, --quiet` start generation in background and return immediately
- `--background <bg>` opaque | transparent (default: opaque)
- `--overwrite` overwrite output file if it exists
- `--dry-run` print resolved settings, do not call the API
- `-v, --version` output the version

## Batch Command

Usage:

```bash
pop-img batch [--quiet] [--overwrite] <input.json>
```

Batch options:

- `-q, --quiet` run the batch in background and return immediately
- `--overwrite` regenerate image even if the output path already exists

Default behavior:

- if an output file already exists, that batch item is skipped

Batch file format:

```json
[
  {
    "path": "./images/hero.png",
    "prompt": "Cinematic mountain sunrise, editorial style",
    "options": {
      "model": "gpt-image-1",
      "size": "1024x1024",
      "quality": "high",
      "background": "opaque"
    },
    "metadata": {
      "campaign": "spring-launch"
    }
  },
  {
    "path": "./images/thumb.webp",
    "promp": "Small product thumbnail on plain background"
  }
]
```

Validation rules:

- root JSON value must be an array
- each item must be an object containing `path` and `prompt` (legacy `promp` is also accepted)
- additional fields in each item are allowed and ignored
- `options`, when present, must be an object and may include `model`, `size`, `quality`, and `background`

## Notes

- This tool writes the returned base64 image or downloads a returned URL to the output file.
- Run `pop-img --help` and `pop-img batch --help` for full CLI help.

## How to run locally (dev)

From the project root:

```bash
npm install
OPENAI_API_KEY="..." node bin/pop-img.js -o ./test.png "A cat wearing sunglasses"
```

## Publish-ready checklist

- `npm login`
- `npm publish`

Or install directly from a git repo:

```bash
npm install -g .
```
