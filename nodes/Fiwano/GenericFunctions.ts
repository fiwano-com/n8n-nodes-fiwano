import {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INode,
	JsonObject,
	NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';

export interface MediaDownloadResult {
	buffer: Buffer;
	mimeType: string;
	fileName: string | undefined;
}

const BASE_URL = 'https://fiwano.com/api/v1';
export const FIWANO_CLIENT_HEADER_VALUE = 'n8n-nodes-fiwano';

// ── Error mapping ────────────────────────────────────────────────────────────

/**
 * Shapes the HTTP layer can hand us for a failed request. n8n may already have
 * wrapped it in a NodeApiError, or pass the underlying axios-style error
 * through; both are probed so the reason survives either path.
 */
interface HttpErrorLike {
	message?: string;
	description?: string;
	httpCode?: string | number;
	statusCode?: number;
	status?: number;
	body?: unknown;
	error?: unknown;
	cause?: unknown;
	/**
	 * Set by NodeApiError when n8n wrapped an axios error. This is the ONLY place
	 * the response body survives that wrapping: `cause`, `errorResponse` and
	 * `response` are all undefined on the wrapper, because ExecutionBaseError
	 * declares `cause` as a bare class field (which resets it) and only assigns it
	 * for non-Error causes. Verified against n8n-workflow's compiled output.
	 */
	context?: { data?: unknown };
	errorResponse?: unknown;
	response?: {
		status?: number;
		statusCode?: number;
		body?: unknown;
		data?: unknown;
		headers?: Record<string, string | string[] | undefined>;
	};
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

/**
 * JSON.stringify that can never throw. Error payloads can carry circular refs
 * (axios attaches request/socket objects), and this mapper runs inside a catch
 * block — throwing here would replace the real API error with a serialization
 * error and lose the cause entirely.
 */
function safeStringify(value: unknown): string | undefined {
	try {
		const text = JSON.stringify(value);
		return text && text !== '{}' ? text : undefined;
	} catch {
		return undefined;
	}
}

/** Largest error body we will try to decode. Real API errors are a few hundred bytes. */
const MAX_DECODED_ERROR_BODY = 64 * 1024;

/**
 * Turn one body candidate into a plain JSON object, or reject it.
 *
 * Three shapes have to be handled beyond a ready-made object:
 * - **Bytes.** `GET /media/{id}` runs with `encoding: 'arraybuffer'`, so even its
 *   JSON error bodies arrive as a Buffer. Decode small ones; never keep large
 *   ones — the payload we pass to NodeApiError ends up in the execution log, and
 *   attaching megabytes of media bytes there would be a real leak.
 * - **Strings.** The action-node helper does not set `json: true`, so an error
 *   body can come back unparsed.
 * - **Arrays.** Never a Fiwano error body; rejected so they cannot masquerade as one.
 */
function coerceBody(candidate: unknown): Record<string, unknown> | undefined {
	if (candidate === null || candidate === undefined) return undefined;

	let text: string | undefined;

	if (typeof candidate === 'string') {
		text = candidate;
	} else if (Buffer.isBuffer(candidate)) {
		if (candidate.byteLength > MAX_DECODED_ERROR_BODY) return undefined;
		text = candidate.toString('utf8');
	} else if (candidate instanceof ArrayBuffer || ArrayBuffer.isView(candidate)) {
		const view = candidate instanceof ArrayBuffer ? new Uint8Array(candidate) : new Uint8Array(
			(candidate as ArrayBufferView).buffer,
			(candidate as ArrayBufferView).byteOffset,
			(candidate as ArrayBufferView).byteLength,
		);
		if (view.byteLength > MAX_DECODED_ERROR_BODY) return undefined;
		text = Buffer.from(view).toString('utf8');
	}

	if (text !== undefined) {
		const trimmed = text.trim();
		if (!trimmed.startsWith('{')) return undefined;
		try {
			const parsed: unknown = JSON.parse(trimmed);
			return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
				? (parsed as Record<string, unknown>)
				: undefined;
		} catch {
			return undefined;
		}
	}

	if (Array.isArray(candidate)) return undefined;
	return asRecord(candidate);
}

/** First usable HTTP status on the error, whatever layer wrapped it. */
function extractStatus(err: HttpErrorLike): number | undefined {
	const candidates: Array<string | number | undefined> = [
		err.httpCode,
		err.statusCode,
		err.status,
		err.response?.status,
		err.response?.statusCode,
	];
	for (const candidate of candidates) {
		const value = typeof candidate === 'string' ? Number(candidate) : candidate;
		// Must be a real HTTP status. NodeApiError derives `httpCode` by scanning keys
		// that include `code`, so a transport code (ECONNREFUSED → NaN) or a Meta
		// error code (131047) can land there; neither may be printed as an HTTP status.
		if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) {
			return value;
		}
	}
	return undefined;
}

/**
 * First response body we can find, across every shape the layer may hand us:
 * a raw axios error, an n8n-wrapped NodeApiError, or a plain object. Order
 * matters — the most specific/faithful source wins.
 */
function extractBody(err: HttpErrorLike): Record<string, unknown> | undefined {
	const direct = [
		err.response?.body,
		err.response?.data,
		err.body,
		err.error,
		// NodeApiError keeps the parsed response body here and nowhere else.
		err.context?.data,
		err.errorResponse,
	];
	for (const candidate of direct) {
		const record = coerceBody(candidate);
		if (record) return record;
	}
	const cause = asRecord(err.cause) as HttpErrorLike | undefined;
	if (cause) {
		const nested = [cause.response?.body, cause.response?.data, cause.body, cause.error];
		for (const candidate of nested) {
			const record = coerceBody(candidate);
			if (record) return record;
		}
	}
	return undefined;
}

/**
 * Flatten a FastAPI `detail` into one readable line.
 *
 * Fiwano returns `detail` as a string for domain errors, as a list of field
 * errors for schema validation (422), and occasionally as a structured object
 * (e.g. `text_too_long`). Without this the node would surface "[object Object]"
 * and hide the actual reason.
 */
function describeDetail(detail: unknown): string | undefined {
	if (typeof detail === 'string') {
		return detail.trim() || undefined;
	}
	if (Array.isArray(detail)) {
		const parts = detail
			.map((entry) => {
				if (typeof entry === 'string') return entry;
				const item = asRecord(entry);
				if (!item) return undefined;
				const loc = Array.isArray(item.loc)
					? (item.loc as unknown[]).filter((p) => p !== 'body').join('.')
					: '';
				const msg = typeof item.msg === 'string' ? item.msg : undefined;
				if (loc && msg) return `${loc}: ${msg}`;
				return msg ?? safeStringify(entry);
			})
			.filter((part): part is string => Boolean(part));
		return parts.length > 0 ? parts.join('; ') : undefined;
	}
	const record = asRecord(detail);
	if (record) {
		// Structured domain errors (`invalid_recipient`, `recipient_equals_sender`,
		// `text_too_long`) carry the human-readable text in `message`; the raw
		// JSON is only the fallback for shapes without one.
		const message = typeof record.message === 'string' ? record.message.trim() : '';
		if (!message) return safeStringify(detail);
		// `no_free_slot` (409 on Generate Setup URL) names the channels holding the
		// subscription slots; without them the author cannot tell what to release.
		const occupiedBy = Array.isArray(record.occupied_by)
			? (record.occupied_by as unknown[]).filter((id): id is string => typeof id === 'string')
			: [];
		return occupiedBy.length > 0 ? `${message} Slots held by: ${occupiedBy.join(', ')}.` : message;
	}
	return undefined;
}

/** `hint` of a structured `detail`, when the API supplied one. */
function detailHint(detail: unknown): string | undefined {
	const record = asRecord(detail);
	const hint = record && typeof record.hint === 'string' ? record.hint.trim() : '';
	return hint || undefined;
}

/**
 * Next step for structured errors that carry a `code` but no `hint` of their
 * own. Without it the per-status fallback would answer a registration `409`
 * with the subscription-slot text, and a `429` with the send rate limit.
 */
const CODE_HINTS: Record<string, string> = {
	whatsapp_pin_incorrect:
		'Ask the number\'s owner for its current 6-digit two-step verification PIN and run Register Number again with PIN added in Additional Fields. A wrong PIN uses one of the few registration attempts Meta allows per number.',
	number_not_registrable:
		'Only an active WhatsApp channel whose number Meta reports as not registered can be registered here. Channel → Get shows the channel\'s health.reason; an inactive channel is reconnected with Generate Setup URL.',
	registration_refused:
		'The error is Meta\'s answer to the registration. Resolve what it names, then run Register Number again.',
	too_many_attempts: 'Fiwano allows 3 registration attempts per channel per hour. Try again later.',
	registration_rate_limited: 'Meta limits registration attempts per number. Try again later.',
	registration_unconfirmed:
		'Meta gave no definitive answer. Run Register Number again later: if the number got registered meanwhile, the call succeeds without registering again.',
};

/** Hint for a structured `detail` by its `code`, when the API gave no `hint`. */
function codeHint(detail: unknown): string | undefined {
	const record = asRecord(detail);
	const code = record && typeof record.code === 'string' ? record.code : '';
	return Object.prototype.hasOwnProperty.call(CODE_HINTS, code) ? CODE_HINTS[code] : undefined;
}

/** Actionable next step per status, so the workflow author isn't left guessing. */
function statusHint(status: number | undefined, retryAfter: string | undefined): string | undefined {
	switch (status) {
		case 401:
			return 'Check the API key on the Fiwano credential (it starts with mip_live_).';
		case 402:
			return 'No active subscription on the account or channel, or the feature (media, templates) needs Pro and the channel is on Starter. Add, renew or upgrade in the Fiwano portal (Billing), or check Subscription → Get Many.';
		case 404:
			return 'The resource does not exist, or it belongs to another Fiwano account.';
		case 409:
			return 'Every subscription slot for this channel type is taken. Reconnect one of those channels, release its slot (Channel → Deactivate, then Update → Release Subscription Slot), or add a subscription.';
		case 410:
			return 'Inbound media expires ~60 minutes after Fiwano receives it. Download it earlier in the workflow, or re-host what you need to keep.';
		case 429:
			return retryAfter
				? `Rate limit reached (10 accepted sends per second per channel; 20 requests per second per API key for everything else). Retry after ${retryAfter}s.`
				: 'Rate limit reached (10 accepted sends per second per channel; 20 requests per second per API key for everything else). Back off and retry.';
		case 502:
			return 'Meta rejected or failed the upstream call. Retrying may help.';
		case 503:
			return retryAfter
				? `Fiwano is shedding load temporarily. Retry after ${retryAfter}s.`
				: 'Fiwano or Meta is temporarily unavailable (for example, a template status could not be confirmed with Meta). Retry shortly.';
		default:
			return undefined;
	}
}

/**
 * Build a NodeApiError that keeps the HTTP status, the API's `detail` payload and
 * the `Retry-After` hint, so the workflow author sees the actionable reason
 * (e.g. which channel already occupies a subscription slot) rather than a bare
 * transport message.
 *
 * Note: NodeApiError runs `setDescriptiveErrorMessage` *after* applying `message`,
 * so when our text contains a node-level error code (ECONNREFUSED, ETIMEDOUT,
 * ENOTFOUND, …) n8n replaces the whole message with its own network diagnosis and
 * moves ours into `messages`. That is deliberate on n8n's side and better for
 * transport failures — do not "fix" the missing prefix by working around it.
 */
export function fiwanoApiError(node: INode, error: unknown, fallback: string): NodeApiError {
	const err = (asRecord(error) ?? {}) as HttpErrorLike;
	const status = extractStatus(err);
	const body = extractBody(err);
	const detail = describeDetail(body?.detail);

	// Headers survive only on an unwrapped error — NodeApiError keeps the body but
	// not the headers, so the hint degrades to its header-less wording there.
	const causeHeaders = (asRecord(err.cause) as HttpErrorLike | undefined)?.response?.headers;
	const rawRetryAfter = err.response?.headers?.['retry-after'] ?? causeHeaders?.['retry-after'];
	const retryAfter = Array.isArray(rawRetryAfter) ? rawRetryAfter[0] : rawRetryAfter;

	const reason = detail ?? (typeof err.message === 'string' && err.message ? err.message : fallback);
	const message = status ? `Fiwano API error (HTTP ${status}): ${reason}` : `Fiwano API error: ${reason}`;

	// NodeApiError's constructor returns the argument untouched when it is itself a
	// NodeApiError, which would discard the options below. Only hand it a plain payload.
	const payload: JsonObject =
		body && !(body instanceof Error) ? (body as JsonObject) : ({ message: reason } as JsonObject);

	return new NodeApiError(node, payload, {
		message,
		// A structured detail's own `hint` names the fix for this exact request;
		// a known `code` comes next; the per-status hint is the generic fallback.
		description: detailHint(body?.detail) ?? codeHint(body?.detail) ?? statusHint(status, retryAfter),
		httpCode: status !== undefined ? String(status) : undefined,
	});
}

// ── Requests ─────────────────────────────────────────────────────────────────

/**
 * Make an authenticated request to the Fiwano API.
 *
 * Called as `fiwanoApiRequest.call(this, ...)` from within an IExecuteFunctions context.
 */
export async function fiwanoApiRequest(
	this: IExecuteFunctions,
	method: string,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
	sendEmptyBody = false,
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		method: method as IHttpRequestOptions['method'],
		url: `${BASE_URL}${path}`,
		headers: {
			'Content-Type': 'application/json',
			'X-Fiwano-Client': FIWANO_CLIENT_HEADER_VALUE,
		},
	};

	// An empty body is dropped, as it always was, unless the endpoint requires a
	// JSON body whose fields are all optional (Register Number without a PIN).
	// n8n-core's axios adapter silently drops an empty object body, so `{}` has
	// to go as the JSON string (Content-Type is already application/json).
	if (body && Object.keys(body).length > 0) {
		options.body = body;
	} else if (sendEmptyBody) {
		options.body = '{}';
	}
	if (qs && Object.keys(qs).length > 0) {
		options.qs = qs;
		// The API reads a repeated parameter (`?status=active&status=expired`); n8n's
		// default `indices` would send `status[0]=…`, which the API does not accept.
		options.arrayFormat = 'repeat';
	}

	try {
		return await this.helpers.httpRequestWithAuthentication.call(
			this,
			'fiwanoApi',
			options,
		) as IDataObject;
	} catch (error) {
		throw fiwanoApiError(this.getNode(), error, 'API request failed');
	}
}

/**
 * The file name from a `Content-Disposition` header (RFC 6266). `filename*`
 * (RFC 5987: `charset'language'percent-encoded`) wins over `filename`, which the
 * API sends as an ASCII fallback with other characters replaced by `_`. A quoted
 * value may contain `;`. Undefined when neither parameter yields a name.
 */
export function contentDispositionFilename(header: unknown): string | undefined {
	if (typeof header !== 'string') return undefined;
	const params: Record<string, string> = {};
	for (const m of header.matchAll(/;\s*([^\s=;]+)\s*=\s*("(?:[^"\\]|\\.)*"|[^;]*)/g)) {
		const key = m[1].toLowerCase();
		let value = m[2].trim();
		if (value.startsWith('"')) value = value.slice(1, -1).replace(/\\(.)/g, '$1');
		if (!(key in params)) params[key] = value;
	}

	const extended = /^([^']*)'[^']*'(.+)$/.exec(params['filename*'] ?? '');
	if (extended) {
		const charset = extended[1].toLowerCase();
		let name: string | undefined;
		try {
			if (charset === 'utf-8' || charset === '') {
				name = decodeURIComponent(extended[2]);
			} else if (charset === 'iso-8859-1') {
				name = extended[2].replace(/%([0-9a-f]{2})/gi, (_, hex: string) =>
					String.fromCharCode(parseInt(hex, 16)),
				);
			}
		} catch {
			// Malformed percent-encoding: fall back to `filename`.
		}
		if (name?.trim()) return name.trim();
	}
	return params.filename?.trim() || undefined;
}

/**
 * Download a binary media file from Fiwano (GET /media/{media_id}).
 * Returns the raw buffer, MIME type, and optional filename from response headers.
 */
export async function fiwanoApiRequestBinary(
	this: IExecuteFunctions,
	mediaId: string,
): Promise<MediaDownloadResult> {
	const options: IHttpRequestOptions = {
		method: 'GET',
		url: `${BASE_URL}/media/${pathSegment(mediaId)}`,
		headers: { 'X-Fiwano-Client': FIWANO_CLIENT_HEADER_VALUE },
		encoding: 'arraybuffer',
		returnFullResponse: true,
	};

	try {
		const response = await this.helpers.httpRequestWithAuthentication.call(
			this,
			'fiwanoApi',
			options,
		) as { body: Buffer; headers: Record<string, string> };

		const mimeType =
			response.headers['content-type']?.split(';')[0].trim() ?? 'application/octet-stream';

		const fileName = contentDispositionFilename(response.headers['content-disposition']);

		return { buffer: Buffer.from(response.body), mimeType, fileName };
	} catch (error) {
		// 410 Gone is the common case here: inbound media expires 60 min after receipt.
		throw fiwanoApiError(this.getNode(), error, 'Failed to download media file');
	}
}

// ── Send results ─────────────────────────────────────────────────────────────

/** Message operations whose HTTP 200 carries the real outcome in `success`/`status`. */
export const SEND_OPERATIONS: ReadonlySet<string> = new Set([
	'send',
	'sendInteractive',
	'sendMedia',
	'sendTemplate',
]);

/**
 * True when a send response reports a permanent failure.
 *
 * The API answers `200` for every send and puts the outcome in the body:
 * `sent` / `queued` are successes (`success: true`), `failed` is final and
 * not retried (`success: false`). Both fields are checked so a response with
 * only one of them still classifies correctly.
 */
export function isFailedSend(response: IDataObject | undefined): boolean {
	if (!response || typeof response !== 'object') return false;
	return response.status === 'failed' || response.success === false;
}

/** The public table of Meta send error codes: always current, for any node version. */
const SEND_ERROR_CODES_URL = 'https://fiwano.com/documentation/errors#send-error-codes';

/**
 * Actionable next step for a Meta send error code, in line with the public
 * "Send error codes" table, so the workflow author reads the advice where the
 * failure is shown. A code without a hint here gets no guess: the error links
 * to that table instead (see FiwanoSendFailedError).
 */
export function sendFailureHint(errorCode: unknown): string | undefined {
	const code = typeof errorCode === 'number' ? errorCode : Number(errorCode);
	switch (code) {
		case 10:
			return 'Meta returns 10 for unrelated causes; the error text says which. Messenger / Instagram: more than 24 hours since the user last wrote (wait for them to write again), Fiwano is not the app in control of the conversation (make Fiwano the Default routing app in the Page\'s conversation routing), or Meta restricted the Page from sending (check Account Quality in Meta Business Suite). WhatsApp, "Application does not have permission for this action": the account is billed through another business\'s line of credit, for example a previous WhatsApp provider — not a token problem, the channel stays connected; add your own payment method in WhatsApp Manager → Overview, and if that provider\'s line of credit is still the payment method, ask them to remove it first. Otherwise Meta denies this action for the account: check it in Meta Business Settings.';
		case 200:
			// One code, different causes; the send response carries no error_subcode,
			// so the hint covers both and Channel → Get tells them apart.
			return 'Meta does not allow this account to send. Instagram: message access is probably turned off; then Channel → Get shows health.status action_required and nothing is received either. The account owner turns it on in the Instagram app: Settings → Messages and story replies → Message requests → Connected tools → Allow access to messages; reconnecting the channel does not help. WhatsApp: not a token problem, the channel stays connected and keeps receiving; check the account in Meta Business Settings.';
		case 100:
			return 'Meta rejected a parameter. Check the recipient (phone number / WhatsApp user ID / PSID / IGSID), the text, or the media URL and size.';
		case 190:
			return 'The channel token is expired or revoked. Reconnect the channel in the Fiwano portal.';
		case 368:
			return 'The account is temporarily blocked for policy violations. Resolve it in Meta Business Manager.';
		case 551:
			return 'This person cannot be messaged right now (they blocked the Page, closed the chat, or never messaged it). Only they can lift it — do not resend automatically.';
		case 803:
			return 'Meta does not know this recipient. Check the identifier.';
		case 131000:
			return 'WhatsApp reported an internal error at Meta ("Something went wrong"). Nothing to fix in the request: send it again.';
		case 131005:
			return 'Meta denied access to send from this WhatsApp account. The error text names the access token, but the cause can be billing. Check the payment method in WhatsApp Manager → Overview: if a previous provider\'s line of credit is still there, ask that provider to remove it, then add your own card. If your own card is already there, reconnect the channel.';
		case 131026:
			return 'The recipient is not reachable on WhatsApp. Verify the number.';
		case 131031:
			return 'Meta has restricted or disabled the WhatsApp Business Account, or could not verify its data. See the reason and request a review in Business Support Home (Meta Business Suite → Account Overview).';
		case 131037:
			return 'The WhatsApp number has no approved display name. Until Meta approves one, a Meta-provided +1 555 number can send only 5 messages in 24 hours. Check the display name status in WhatsApp Manager → Phone numbers; if Meta declined it, change the name and submit it again.';
		case 131042:
			return 'Payment problem on the WhatsApp Business Account (for example no payment method attached). This is Meta billing, not your Fiwano subscription: fix billing for the account in Meta Business Settings, then resend.';
		case 131047:
			return 'The 24-hour customer-service window is closed. Send an approved WhatsApp template instead (Send Template).';
		case 131051:
			return 'This message type is not supported on the channel. Check channel capabilities.';
		case 131052:
			return 'Meta could not download the media URL. Verify it returns 200 with the right Content-Type and that the signature has not expired.';
		case 131053:
			return 'Meta could not process the media. Check the format and size; if it persists, host on S3 / GCS / R2.';
		case 131056:
			return 'Too many messages to this recipient in a short time. Wait before sending to them again.';
		case 131057:
			return 'The WhatsApp Business Account is in maintenance mode (for example a throughput upgrade). Usually temporary: send again later.';
		case 131062:
			return 'Authentication templates cannot be sent to a WhatsApp user ID. Send it to the user\'s phone number.';
		case 132000:
		case 132012:
			return 'The template variables do not match the template. Check the values and their count for each component.';
		case 132001:
			return 'Meta does not have this template approved in this language. Check the template name, language and status (Template → Get Many).';
		case 132015:
		case 132016:
			return 'Meta has paused or disabled this template (low quality). Check it in WhatsApp Manager, or use another approved template.';
		case 133010:
			return 'The WhatsApp number is not registered on the WhatsApp Business Platform: the WhatsApp Business App connection was not completed. Reconnect the channel choosing WhatsApp Business App and finish the connection step in the app.';
		default:
			return undefined;
	}
}

/**
 * A send the API completed but Meta rejected (`status: "failed"`, final — Fiwano
 * does not retry it).
 *
 * Raised only when the node's **Error on Failed Send** option is on. It keeps
 * the full API response so the error-output item can carry `message_id`,
 * `error_code` and `status` next to the error text.
 */
export class FiwanoSendFailedError extends NodeOperationError {
	readonly response: IDataObject;

	constructor(node: INode, response: IDataObject, itemIndex: number) {
		const reason =
			typeof response.error === 'string' && response.error.trim()
				? response.error.trim()
				: 'Meta rejected the message';
		const code = response.error_code;
		const suffix = code !== undefined && code !== null ? ` (Meta error ${String(code)})` : '';
		super(node, `Send failed: ${reason}${suffix}`, {
			itemIndex,
			description:
				sendFailureHint(code) ??
				'Fiwano did not retry this send. Fix the cause before sending again' +
					(suffix ? `; what the code means and what to do: ${SEND_ERROR_CODES_URL} .` : '.') +
					' For Send Text, Send Media and Send Interactive the channel owner also gets a delivery digest email.',
		});
		this.response = response;
	}
}

/**
 * Factory for {@link FiwanoSendFailedError}. execute() throws through this call
 * rather than `throw new FiwanoSendFailedError(...)`: the n8n verification rule
 * `node-execute-block-wrong-error-thrown` only accepts the core error classes
 * in a `throw new` inside execute, and the instance is still a NodeOperationError.
 */
export function fiwanoSendFailedError(node: INode, response: IDataObject, itemIndex: number): NodeOperationError {
	return new FiwanoSendFailedError(node, response, itemIndex);
}

// ── Recipient guard ──────────────────────────────────────────────────────────

const RECIPIENT_HELP =
	'To reply to the sender of a Fiwano Trigger event, use {{ $json.data.from }} (message.received). ' +
	'Delivery-status events (delivered / read) carry data.recipient instead, and there is no sender to reply to.';

/**
 * Explain why a recipient value can never be sent, or return `undefined`.
 *
 * Deliberately a strict subset of the API's own `invalid_recipient` preflight:
 * only an empty value and a value without any digit are refused here — both
 * are impossible for every channel type (a phone number and every Meta user
 * ID contain digits). The node does not know the channel type, so the
 * numeric-only rule for Instagram/Facebook stays on the API side. Catching
 * these locally gives the author a message that names the fix instead of a
 * bare HTTP 400, and skips the request.
 */
/**
 * One ID as a URL path segment: surrounding whitespace removed (IDs pasted or
 * built by expressions often carry it, and it turned a valid ID into a 404),
 * then percent-encoded so `?`, `#` or `%` cannot change which URL is called.
 * Every Fiwano ID is alphanumeric, so a valid ID comes out unchanged.
 * `String()` keeps the previous handling of non-string values exactly.
 */
export function pathSegment(value: unknown): string {
	return encodeURIComponent(String(value).trim());
}

/**
 * Send Text's request body. `preview_url` is sent only when Link Preview is on,
 * so a node without the option sends exactly the request it sent before. An
 * expression may give the string `"true"`; anything else means off.
 */
export function textBody(channelId: string, recipient: string, text: string, previewUrl: unknown): IDataObject {
	const body: IDataObject = { channel_id: channelId, recipient, text };
	const on = previewUrl === true || (typeof previewUrl === 'string' && previewUrl.trim().toLowerCase() === 'true');
	if (on) body.preview_url = true;
	return body;
}

// ── Mark as Read ─────────────────────────────────────────────────────────────

const MESSAGE_ID_HELP =
	'Use {{ $json.data.message_id }} of the Fiwano Trigger event you are answering (message.received), unchanged — ' +
	'not the message_id a send returns, which is a Fiwano ID.';

/**
 * Explain why a Message ID can never be marked read, or return `undefined`.
 *
 * Only an empty value and an object (a broken expression such as
 * `{{ $json.data }}`, also in its `[object Object]` string form) are refused —
 * neither names a message. Everything else goes to the API, which owns the
 * real checks (a Fiwano message UUID is `400 invalid_message_id`).
 */
export function messageIdProblem(messageId: unknown): { message: string; description: string } | undefined {
	const value = messageId === undefined || messageId === null ? '' : messageId;
	if ((value !== null && typeof value === 'object') || String(value).trim().startsWith('[object')) {
		return {
			message: 'Message ID resolved to an object, not an identifier.',
			description: `The expression returns a whole object — use its "message_id" field. ${MESSAGE_ID_HELP}`,
		};
	}
	if (!String(value).trim()) {
		return { message: 'Message ID is empty.', description: `The Message ID expression resolved to nothing. ${MESSAGE_ID_HELP}` };
	}
	return undefined;
}

/**
 * Mark as Read's request body. `typing` is sent only when Show Typing Indicator
 * is on (an expression may give the string `"true"`); the API's default is off.
 */
export function markReadBody(channelId: string, recipient: string, messageId: unknown, typing: unknown): IDataObject {
	const body: IDataObject = { channel_id: channelId, recipient, message_id: String(messageId).trim() };
	const on = typing === true || (typeof typing === 'string' && typing.trim().toLowerCase() === 'true');
	if (on) body.typing = true;
	return body;
}

/** A Mark as Read response Meta refused (`200` + `success: false`). */
export function isRefusedMarkRead(response: IDataObject | undefined): boolean {
	return Boolean(response && typeof response === 'object' && response.success === false);
}

/**
 * Channel → Generate Setup URL's request body. `language` is sent only when
 * given, so a node without the option sends the request it sent before. The
 * value goes out as typed (trimmed): the API accepts regional variants and
 * answers an unsupported language with English, never an error.
 */
export function setupUrlBody(channelType: string, redirectUri: string, language: unknown): IDataObject {
	const body: IDataObject = { channel_type: channelType, redirect_uri: redirectUri };
	const value = language === undefined || language === null ? '' : String(language).trim();
	if (value) body.language = value;
	return body;
}

/**
 * Channel → Register Number's request body. The PIN is sent only when given
 * (the API asks for it only after `whatsapp_pin_incorrect`); its format is
 * checked by the API, which answers `422` naming the field.
 */
export function registerNumberBody(pin: unknown): IDataObject {
	const value = pin === undefined || pin === null ? '' : String(pin).trim();
	return value ? { pin: value } : {};
}

/**
 * Subscription → Get Many's Status filter as the list sent in `?status=`.
 * The editor gives an array; an expression may give one status or a
 * comma-separated string. Values are trimmed and lowercased; empty ones are
 * dropped, so an empty result means "no filter" (every subscription). Unknown
 * statuses are passed through for the API to reject with its own `422`.
 */
export function subscriptionStatusFilter(raw: unknown): string[] {
	const values = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
	return values
		.filter((v): v is string => typeof v === 'string')
		.map((v) => v.trim().toLowerCase())
		.filter((v) => v.length > 0);
}

/**
 * Send Template's Variables parameter. A JSON string is parsed, an object from an
 * expression is used as is, an empty value means "no variables". Anything else
 * (an unparsable string, a number) is invalid.
 */
export function templateVariables(raw: unknown): { value?: unknown; invalid?: true } {
	if (!raw) return {};
	if (typeof raw === 'string') {
		if (raw.trim() === '') return {};
		try {
			return { value: JSON.parse(raw) as unknown };
		} catch {
			return { invalid: true };
		}
	}
	if (typeof raw === 'object') return { value: raw };
	return { invalid: true };
}

/** Parameters of Send Interactive, as read from the node. */
export interface InteractiveInput {
	type: string;
	text: unknown;
	/** `fields` (fixedCollection) or `json` (array) — buttons and quick replies only. */
	input?: string;
	buttons?: unknown;
	quickReplies?: unknown;
	cards?: unknown;
	listButton?: unknown;
	listSections?: unknown;
}

const CARDS_EXAMPLE =
	'[{"image_url":"https://…","title":"…","buttons":[{"type":"reply","id":"…","title":"…"}]}]';
const SECTIONS_EXAMPLE = '[{"title":"…","rows":[{"id":"…","title":"…"}]}]';
const BUTTONS_EXAMPLE = '[{"type":"reply","id":"…","title":"…"}]';
const QUICK_REPLIES_EXAMPLE = '[{"id":"…","title":"…"}]';

/** A JSON-array parameter: a JSON string is parsed, an array from an expression is used as is. */
function jsonArray(raw: unknown): unknown[] | undefined {
	let value = raw;
	if (typeof raw === 'string') {
		if (raw.trim() === '') return undefined;
		try {
			value = JSON.parse(raw) as unknown;
		} catch {
			return undefined;
		}
	}
	return Array.isArray(value) && value.length > 0 ? value : undefined;
}

/** Rows of a multi-value fixedCollection (`{ <option>: [...] }`). */
function collectionRows(raw: unknown, option: string): IDataObject[] {
	const rows = raw && typeof raw === 'object' ? (raw as IDataObject)[option] : undefined;
	return Array.isArray(rows) ? (rows as IDataObject[]) : [];
}

/**
 * Request body of Send Interactive minus `channel_id` / `recipient`, or the
 * reason it cannot be built. Only shapes the request: limits and channel rules
 * stay on the API (400 invalid_interactive_request with reason and hint, or a
 * 422 naming the field), so the node never refuses what the API would accept
 * beyond "nothing to send".
 */
export function interactiveBody(input: InteractiveInput): { body?: IDataObject; problem?: string } {
	const body: IDataObject = {};
	// The API rejects a blank text, and cards on Instagram/Messenger take none:
	// an empty field means "no text".
	const text = input.text === undefined || input.text === null ? '' : String(input.text);
	if (text.trim()) body.text = text;

	if (input.type === 'buttons' && input.input === 'json') {
		const buttons = jsonArray(input.buttons);
		if (!buttons) return { problem: `Buttons must be a non-empty JSON array, e.g. ${BUTTONS_EXAMPLE}` };
		body.buttons = buttons as IDataObject[];
		return { body };
	}
	if (input.type === 'quickReplies' && input.input === 'json') {
		const quickReplies = jsonArray(input.quickReplies);
		if (!quickReplies) {
			return { problem: `Quick Replies must be a non-empty JSON array, e.g. ${QUICK_REPLIES_EXAMPLE}` };
		}
		body.quick_replies = quickReplies as IDataObject[];
		return { body };
	}
	if (input.type === 'buttons') {
		const buttons = collectionRows(input.buttons, 'button').map((button) => {
			// Hidden fields keep what was typed before the type changed; send only
			// the one the button type takes, so a stale value cannot fail the send.
			const type = button.type === 'url' ? 'url' : 'reply';
			const out: IDataObject = { type, title: String(button.title ?? '') };
			if (type === 'url') out.url = String(button.url ?? '').trim();
			else out.id = String(button.id ?? '');
			return out;
		});
		if (buttons.length === 0) return { problem: 'Add at least one button' };
		body.buttons = buttons;
		return { body };
	}
	if (input.type === 'quickReplies') {
		const quickReplies = collectionRows(input.quickReplies, 'quickReply').map((item) => ({
			id: String(item.id ?? ''),
			title: String(item.title ?? ''),
		}));
		if (quickReplies.length === 0) return { problem: 'Add at least one quick reply' };
		body.quick_replies = quickReplies;
		return { body };
	}
	if (input.type === 'cards') {
		const cards = jsonArray(input.cards);
		if (!cards) return { problem: `Cards must be a non-empty JSON array, e.g. ${CARDS_EXAMPLE}` };
		body.cards = cards as IDataObject[];
		return { body };
	}
	if (input.type === 'list') {
		const sections = jsonArray(input.listSections);
		if (!sections) {
			return { problem: `List Sections must be a non-empty JSON array, e.g. ${SECTIONS_EXAMPLE}` };
		}
		body.list = {
			button: input.listButton === undefined || input.listButton === null ? '' : String(input.listButton),
			sections: sections as IDataObject[],
		};
		return { body };
	}
	return { problem: `Unknown interactive type: ${String(input.type)}` };
}

/**
 * Channel → Update with nothing to send: no field added, or every value left
 * out (empty text, Clear Webhook URL / Release Subscription Slot off). The API
 * requires a JSON body, so the request could only fail with `422 Field
 * required`; refusing locally names the fix instead. `PATCH {}` is not sent on
 * purpose — a call that changes nothing still writes an audit entry.
 */
export function channelUpdateProblem(body: IDataObject): { message: string; description: string } | undefined {
	if (Object.keys(body).length > 0) return undefined;
	return {
		message: 'Nothing to update: Update Fields has nothing to send',
		description:
			'Add a field with a value. Empty text fields and switched-off toggles send nothing, so an empty Webhook URL or Subscription ID never clears a webhook or releases a slot. To update only some items, put an IF node before this one.',
	};
}

export function recipientProblem(recipient: unknown): { message: string; description: string } | undefined {
	if (recipient !== null && typeof recipient === 'object') {
		return {
			message: 'Recipient resolved to an object, not an identifier.',
			description: `The expression returns a whole object — use its "from" field, e.g. {{ $json.data.from }} rather than {{ $json.data }}. ${RECIPIENT_HELP}`,
		};
	}
	const value = recipient === undefined || recipient === null ? '' : String(recipient).trim();
	if (!value) {
		return {
			message: 'Recipient is empty.',
			description: `The Recipient expression resolved to nothing. ${RECIPIENT_HELP}`,
		};
	}
	if (!/[0-9]/.test(value)) {
		const shown = value.length > 40 ? `${value.slice(0, 40)}…` : value;
		const objectLike = value.startsWith('[object');
		return {
			message: `Recipient "${shown}" contains no digits.`,
			description: objectLike
				? `The value is a serialized object — use its "from" field, e.g. {{ $json.data.from }} rather than {{ $json.data }}. ${RECIPIENT_HELP}`
				: `A recipient is a phone number or WhatsApp user ID (WhatsApp), IGSID (Instagram) or PSID (Facebook) — all contain digits. ${RECIPIENT_HELP}`,
		};
	}
	return undefined;
}
