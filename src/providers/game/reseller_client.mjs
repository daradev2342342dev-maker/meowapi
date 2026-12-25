/**
 * Fox Store Reseller API — Node.js client (ES module)
 * Requires Node.js 18+ (built-in fetch + node:crypto).
 *
 *   import { ResellerClient } from "./reseller_client.mjs";
 *
 *   const api = new ResellerClient({
 *     uid: 123456789,         // Profile → API Key
 *     apiKey: "your-api-key",
 *     apiSecret: "your-api-secret",
 *   });
 *
 *   console.log(await api.balance());
 *   const order = await api.order({ gameCode: "mlbb", itemCode: "mlbb_86", player_id: "123456789" });
 *   console.log(await api.orderStatus(order.id));
 */

import crypto from "node:crypto";

const DEFAULT_BASE = "https://api.topupfoxbot.com/v1";

// AES-256-GCM key derived from the api_secret (matches Python's _aes_key).
function _aesKey(apiSecret) {
  return crypto.createHash("sha256").update(`fox-transport-v1:${apiSecret}`).digest();
}

// Encrypt an object. Layout: nonce (12) + ciphertext (N) + tag (16), base64url-encoded.
function _enc(key, apiKey, obj) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
  const plain = Buffer.from(JSON.stringify(obj));
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  const data = Buffer.concat([nonce, ciphertext, tag]).toString("base64url");
  // Match the padded base64url format of the official Python client.
  return { _enc: 1, token: apiKey, data: data.padEnd(Math.ceil(data.length / 4) * 4, "=") };
}

function _dec(key, obj) {
  if (!obj || obj._enc !== 1) return obj;
  const buf = Buffer.from(obj.data, "base64url");
  const nonce = buf.subarray(0, 12);
  const tag = buf.subarray(buf.length - 16);
  const ciphertext = buf.subarray(12, buf.length - 16);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString());
}

export class ResellerClient {
  constructor({ uid, apiKey, apiSecret, base = DEFAULT_BASE } = {}) {
    this.uid = uid;
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
    this._base = base.replace(/\/+$/, "");
    // The signature covers the exact request path the server sees
    // (e.g. "/v1/orders"). Derived the same way as reseller_client.py.
    this._basePath = new URL(this._base).pathname.replace(/\/+$/, "");
    this._key = _aesKey(apiSecret);
  }

  _sign(method, path, business) {
    // Sort keys to match Python's json.dumps(sort_keys=True).
    const sorted = Object.fromEntries(Object.entries(business).sort());
    const bodyStr = method === "GET" ? "" : JSON.stringify(sorted);
    const bodyHash = crypto.createHash("sha256").update(bodyStr).digest("hex");
    const reqTime = String(Date.now());
    const nonce = crypto.randomUUID();
    const msg = [method, this._basePath + path, bodyHash, reqTime, nonce, this.apiKey].join("\n");
    const signature = crypto.createHmac("sha256", this.apiSecret).update(msg).digest("hex");
    return { ...business, req_time: reqTime, nonce, hash: bodyHash, token: this.apiKey, signature };
  }

  async _get(path, { signed = false } = {}) {
    const headers = { "X-Uid": String(this.uid) };
    let url = `${this._base}${path}`;
    if (signed) {
      const p = this._sign("GET", path, {});
      url += "?" + new URLSearchParams({
        req_time: p.req_time, nonce: p.nonce, hash: p.hash, token: p.token, signature: p.signature,
      });
    } else {
      headers["X-Api-Key"] = this.apiKey;
    }
    const res = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(12000) });
    if (!res.ok) {
      const detail = await res.json().then(data => _dec(this._key, data)).catch(() => null);
      throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, detail });
    }
    return _dec(this._key, await res.json());
  }

  async _post(path, body = {}, { signed = false } = {}) {
    const headers = { "X-Uid": String(this.uid), "Content-Type": "application/json" };
    let payload;
    if (signed) {
      payload = _enc(this._key, this.apiKey, this._sign("POST", path, body));
    } else {
      headers["X-Api-Key"] = this.apiKey;
      payload = _enc(this._key, this.apiKey, body);
    }
    const res = await fetch(`${this._base}${path}`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000), headers, body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const detail = await res.json().then(data => _dec(this._key, data)).catch(() => null);
      throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, detail });
    }
    return _dec(this._key, await res.json());
  }

  // ---- API methods ----

  async me()       { return this._get("/users/me"); }
  async balance()  { return parseFloat((await this.me()).balance); }
  async deposits() { return this._get("/balance/deposits"); }
  async games()    { return this._get("/games"); }
  async game(code) { return this._get(`/games/${code}`); }

  /** lookup("mlbb", { player_id: "123456789", server_id: "2001" }) */
  async lookup(gameCode, inputValues) {
    return this._post(`/games/${gameCode}/lookup`, { input_values: inputValues });
  }

  /**
   * order({ gameCode: "mlbb", itemCode: "mlbb_86", player_id: "123456789" })
   * order({ gameItemId: 17, player_id: "123456789", server_id: "2001" })
   * Any extra key-value pairs become player input fields on the order body.
   */
  async order({ gameCode, itemCode, gameItemId, reference, ...inputValues } = {}) {
    const body = { ...inputValues, reference: reference ?? crypto.randomUUID() };
    if (gameItemId != null) {
      body.game_item_id = gameItemId;
    } else {
      body.game_code = gameCode;
      body.item_code = itemCode;
    }
    return this._post("/orders", body, { signed: true });
  }

  async orders()          { return this._get("/orders", { signed: true }); }
  async orderStatus(id)   { return this._get(`/orders/${id}`, { signed: true }); }
  async rotateKey()       { return this._post("/users/me/api-key/rotate", {}, { signed: true }); }
}


