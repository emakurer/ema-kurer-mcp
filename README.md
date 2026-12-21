# @emakurer/mcp — EMA Kurer MCP Server & CLI

Official-spec **Model Context Protocol (MCP) server** (`ema-mcp`) and **command-line interface** (`ema`) for **EMA Kurer Customer API v1** (`https://api.emakurer.dk/api/v1`).

Built strictly against EMA Kurer's verified Customer API v1 OpenAPI specification (`docs/api/openapi.yaml`) — no invented endpoints or fields.

## Features

- **MCP Server (`ema-mcp`)** over `stdio` for Claude Desktop, Cursor, ChatGPT/MCP clients, and AI coding agents.
- **CLI (`ema`)** for terminal workflows, scripts, CI checks, and agent automation.
- **Full Customer API v1 coverage** (all 8 live REST endpoints + local Sjælland postal coverage validation).
- **Safe by default**: reads `EMA_API_KEY` and `EMA_API_BASE_URL` from environment variables, supports `ema_test_` keys, and redacts secrets from all error output.

## Configuration

| Environment Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `EMA_API_KEY` | Yes (for API calls) | — | Customer API key (`ema_test_...` or `ema_live_...`), sent via `X-EMA-API-Key`. |
| `EMA_API_BASE_URL` | No | `https://api.emakurer.dk` | Base host (with or without `/api/v1`). |

> **Tip:** Always start with an `ema_test_...` key created in `portal.emakurer.dk` (**Opsætning & Vejledning → Opret testnøgle**). Test parcels generate real PDF/ZPL labels marked `EKSEMPEL – IKKE GYLDIG` and are excluded from pickup counts, routing, and invoicing.

## Installation (Local / Development)

```bash
npm install
npm run build
npm test
```

## MCP Server Setup

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "ema-kurer": {
      "command": "npx",
      "args": ["-y", "-p", "@emakurer/mcp", "ema-mcp"],
      "env": {
        "EMA_API_KEY": "ema_test_your_key_here",
        "EMA_API_BASE_URL": "https://api.emakurer.dk"
      }
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "ema-kurer": {
      "command": "node",
      "args": ["/workspace/ema-kurer-mcp-cli/dist/bin/ema-mcp.js"],
      "env": {
        "EMA_API_KEY": "ema_test_your_key_here",
        "EMA_API_BASE_URL": "https://api.emakurer.dk"
      }
    }
  }
}
```

### Available MCP Tools

| Tool | Backing Endpoint | Description |
| --- | --- | --- |
| `check_health` | `GET /api/v1/health` | Verify API availability and whether the key is `live` or `test`. |
| `check_coverage` | Local rule check | Validate Danish postal code against EMA Kurer's Sjælland coverage rules (1000–3699, 4000–4799 excl. Bornholm & ferry islands). |
| `create_shipment` | `POST /api/v1/parcels` | Create a parcel (idempotent on `orderReference`, max 11 kg, dry standard parcels). |
| `list_shipments` | `GET /api/v1/parcels?orderReference=` | List parcels matching an exact `orderReference`. |
| `track_shipment` | `GET /api/v1/parcels/{trackingNumber}` | Read parcel status, Danish `statusLabel`, and event timeline. |
| `get_label` | `GET /api/v1/parcels/{trackingNumber}/label.{pdf\|zpl}` | Download 10×15 cm PDF (base64) or 203 dpi ZPL label. |
| `cancel_shipment` | `POST /api/v1/parcels/{trackingNumber}/cancel` | Cancel a parcel before pickup (`CREATED`, `LABEL_GENERATED`, `READY_FOR_PICKUP`). |
| `get_proof_of_delivery` | `GET /api/v1/parcels/{trackingNumber}/pod` | Read proof of delivery once delivered. |

## CLI Usage (`ema`)

```bash
export EMA_API_KEY="ema_test_your_key_here"

# Check API key & live/test mode
ema config test

# Check Sjælland postal code coverage locally
ema coverage check 4600

# Create a shipment
ema shipment create \
  --order "WEB-10042" \
  --name "Anna Jensen" \
  --address "Nørrebrogade 45" \
  --address2 "2. tv" \
  --postal "2200" \
  --city "København N" \
  --phone "+4522334455" \
  --service SAME_DAY_EVENING \
  --weight 1.4

# List parcels for an order reference
ema shipment list --order "WEB-10042"

# Track a shipment
ema shipment track EMA261220A1B2C3

# Download 10x15 cm PDF or ZPL label
ema label get EMA261220A1B2C3 --format pdf --out ./label.pdf
ema label get EMA261220A1B2C3 --format zpl

# Cancel a shipment before pickup
ema shipment cancel EMA261220A1B2C3 --reason "Customer requested cancellation"

# Get proof of delivery
ema shipment pod EMA261220A1B2C3
```

## Service Types

- `SAME_DAY_EVENING` (aliases: `EVENING`, `AFTEN`, `AFTENLEVERING`): Evening delivery 18:15–22:30 (Monday–Friday)
- `EXPRESS` (alias: `SAME_DAY`): Same-day delivery 08:00–22:00
- `NEXT_DAY`: Evening window + 1 weekday
- `WITHIN_2_DAYS` (alias: `STANDARD`): Evening window + 2 weekdays

## License

MIT
