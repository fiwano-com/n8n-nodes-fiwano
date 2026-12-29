import { INodeProperties } from 'n8n-workflow';

export const channelOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['channel'] } },
	options: [
		{
			name: 'Deactivate',
			value: 'delete',
			action: 'Deactivate a channel',
			description: 'Stop a channel sending and receiving. This is a soft delete: the channel ID, its history and its subscription slot are kept so the same Meta account can be reconnected later.',
		},
		{
			name: 'Exchange Setup Code',
			value: 'exchangeCode',
			action: 'Exchange a setup code for channel data',
			description: 'Exchange the one-time code from the setup redirect for channel data',
		},
		{
			name: 'Generate Setup URL',
			value: 'setupUrl',
			action: 'Generate a channel setup link',
			description: 'Generate a setup URL to connect a new channel, or to reconnect an inactive one. The user connects the channel in Meta\'s window: Embedded Signup for WhatsApp, Facebook Login for Business for Instagram and Facebook. Valid until the returned expires_at — currently 60 min. Fails with 402 when the account has no active subscription, and with 409 when every subscription slot of that type is taken (the error names the channels holding them). When a prepaid subscription would take the channel, it fails with 402 insufficient_credits or 409 channel_limit_reached instead.',
		},
		{
			name: 'Get',
			value: 'get',
			action: 'Get a channel',
			description: 'Retrieve details of a specific channel',
		},
		{
			name: 'Get Many',
			value: 'getAll',
			action: 'Get many channels',
			description: 'Retrieve many connected channels',
		},
		{
			name: 'Register Number',
			value: 'registerNumber',
			action: 'Register a channel number',
			description: 'Register a WhatsApp channel\'s number on the WhatsApp Business Platform without reconnecting — for a channel whose health is action_required because Meta reports the number is not registered. Returns the channel; health.status is ok on success.',
		},
		{
			name: 'Update',
			value: 'update',
			action: 'Update a channel',
			description: 'Update the webhook URL, secret and events for a channel — and move it between subscriptions or release its subscription slot',
		},
	],
	default: 'getAll',
};

export const channelFields: INodeProperties[] = [
	// ── Channel ID (get, update, delete) ─────────────────────────────
	{
		displayName: 'Channel ID',
		name: 'channelId',
		type: 'string',
		default: '',
		required: true,
		description: 'The channel ID (from Get Many or the Fiwano portal)',
		displayOptions: {
			show: { resource: ['channel'], operation: ['get', 'update', 'delete'] },
		},
	},

	// ── Register Number ──────────────────────────────────────────────
	// Its own Channel ID entry: the shared one is keyed in the contract by its
	// displayOptions, and widening them would show up as a changed parameter.
	{
		displayName: 'Channel ID',
		name: 'channelId',
		type: 'string',
		default: '',
		required: true,
		description: 'The WhatsApp channel whose number to register (from Get Many or the Fiwano portal)',
		displayOptions: {
			show: { resource: ['channel'], operation: ['registerNumber'] },
		},
	},
	{
		displayName: 'Additional Fields',
		name: 'registerAdditionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: { resource: ['channel'], operation: ['registerNumber'] },
		},
		options: [
			{
				displayName: 'PIN',
				name: 'pin',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				placeholder: 'e.g. 123456',
				description: 'The number\'s current 6-digit two-step verification PIN. Leave it out on the first try; add it only after the error whatsapp_pin_incorrect. A wrong PIN uses one of the few registration attempts Meta allows per number.',
			},
		],
	},

	// ── Generate Setup URL ───────────────────────────────────────────
	{
		displayName: 'Channel Type',
		name: 'channelType',
		type: 'options',
		options: [
			{ name: 'WhatsApp', value: 'whatsapp' },
			{ name: 'Instagram', value: 'instagram' },
			{ name: 'Facebook Messenger', value: 'facebook' },
		],
		default: 'whatsapp',
		required: true,
		description: 'The type of channel to connect',
		displayOptions: {
			show: { resource: ['channel'], operation: ['setupUrl'] },
		},
	},
	{
		displayName: 'Redirect URI',
		name: 'redirectUri',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'https://yourapp.com/callback',
		description: 'Where users land after connecting — must be registered via Redirect URI → Add',
		displayOptions: {
			show: { resource: ['channel'], operation: ['setupUrl'] },
		},
	},
	{
		displayName: 'Additional Fields',
		name: 'setupAdditionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: { resource: ['channel'], operation: ['setupUrl'] },
		},
		options: [
			{
				displayName: 'Language',
				name: 'language',
				type: 'string',
				default: '',
				placeholder: 'e.g. es',
				// Concatenated on purpose: the miscased-id lint rule checks plain
				// literals only and would turn the language code `id` into `ID`.
				description: 'Language of the Fiwano page the user sees before Meta\'s window: ar, en, es, fr, id, ka, pt-BR or sr. ' +
					'A locale such as es-MX works too. English when empty or not supported. The user can switch it on the page.',
			},
		],
	},

	// ── Exchange Setup Code ──────────────────────────────────────────
	{
		displayName: 'Setup Code',
		name: 'code',
		type: 'string',
		default: '',
		required: true,
		description: 'The one-time code from the setup redirect (?code=…). Expires in 5 minutes, single-use.',
		displayOptions: {
			show: { resource: ['channel'], operation: ['exchangeCode'] },
		},
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: { resource: ['channel'], operation: ['exchangeCode'] },
		},
		options: [
			{
				displayName: 'Track Echo Statuses',
				name: 'echo_statuses',
				type: 'boolean',
				default: false,
				description: 'Whether to track delivered/read/failed statuses for echoed messages, delivered through your regular status events (no effect unless Message Echo is enabled). Off = echo is a one-off copy with no status follow-ups. Instagram echoes get read only — Meta provides no delivered for them.',
			},
			{
				displayName: 'Webhook URL',
				name: 'webhook_url',
				type: 'string',
				default: '',
				placeholder: 'https://your-n8n.example.com/webhook/…',
				description: 'HTTPS URL to receive webhook events. Can also be set later via Channel → Update.',
			},
			{
				displayName: 'Webhook Secret',
				name: 'webhook_secret',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				description: 'HMAC-SHA256 secret for signature verification (max 64 characters). Auto-generated if omitted.',
			},
			{
				displayName: 'Webhook Events',
				name: 'webhook_events',
				type: 'multiOptions',
				default: [],
				description: 'Event types to deliver to the webhook URL. By default no events are enabled — you must select at least one to receive webhooks. Available events depend on the channel type.',
				options: [
					{ name: 'Conversation Referral', value: 'conversation.referral', description: 'Returning user clicked an ad or an m.me / ig.me link into an existing conversation (Instagram and Facebook only)' },
					{ name: 'Message Delivered', value: 'message.delivered', description: 'Message delivered to recipient (all channels)' },
					{ name: 'Message Echo', value: 'message.echo', description: 'Copy of a message sent outside Fiwano (all channels; WhatsApp Coexistence numbers only)' },
					{ name: 'Message Failed', value: 'message.failed', description: 'Message delivery failed (all channels)' },
					{ name: 'Message Read', value: 'message.read', description: 'Message read by recipient (all channels)' },
					{ name: 'Message Received', value: 'message.received', description: 'Incoming message from a user (all channels)' },
					{ name: 'Message Sent', value: 'message.sent', description: 'Message accepted by Meta (WhatsApp only)' },
				],
			},
		],
	},

	// ── Update ───────────────────────────────────────────────
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: { resource: ['channel'], operation: ['update'] },
		},
		options: [
			{
				displayName: 'Clear Webhook URL',
				name: 'clear_webhook_url',
				type: 'boolean',
				default: false,
				description: 'Whether to remove the webhook URL from this channel. Event delivery stops until a URL is set again; the secret and the event selection are kept. Takes precedence over Webhook URL when both are present.',
			},
			{
				displayName: 'Release Subscription Slot',
				name: 'release_subscription_slot',
				type: 'boolean',
				default: false,
				description: 'Whether to unbind this channel from its subscription, freeing the slot for a different channel of the same type. The channel must already be deactivated. This is effectively permanent: once another channel takes the freed slot, this one cannot be reconnected until a slot is free again. Takes precedence over Subscription ID.',
			},
			{
				displayName: 'Subscription ID',
				name: 'subscription_id',
				type: 'string',
				default: '',
				placeholder: 'e.g. a1b2c3d4e5f67890',
				description:
					'Move the channel to another subscription (use an ID from Subscription → Get Many), ' +
					'including a prepaid subscription, which holds any number of channels of each type. ' +
					'An empty value is ignored — to unbind, use Release Subscription Slot instead. ' +
					'Moving is reversible and causes no downtime, but moving to a Starter subscription ' +
					'stops media and template sending immediately.',
			},
			{
				displayName: 'Track Echo Statuses',
				name: 'echo_statuses',
				type: 'boolean',
				default: false,
				description: 'Whether to track delivered/read/failed statuses for echoed messages, delivered through your regular status events (no effect unless Message Echo is enabled). Off = echo is a one-off copy with no status follow-ups. Instagram echoes get read only — Meta provides no delivered for them.',
			},
			{
				displayName: 'Webhook Events',
				name: 'webhook_events',
				type: 'multiOptions',
				default: [],
				description: 'Event types to deliver. Empty array disables all events. Available events depend on channel type.',
				options: [
					{ name: 'Conversation Referral', value: 'conversation.referral', description: 'Returning user clicked an ad or an m.me / ig.me link into an existing conversation (Instagram and Facebook only)' },
					{ name: 'Message Delivered', value: 'message.delivered', description: 'Message delivered to recipient (all channels)' },
					{ name: 'Message Echo', value: 'message.echo', description: 'Copy of a message sent outside Fiwano (all channels; WhatsApp Coexistence numbers only)' },
					{ name: 'Message Failed', value: 'message.failed', description: 'Message delivery failed (all channels)' },
					{ name: 'Message Read', value: 'message.read', description: 'Message read by recipient (all channels)' },
					{ name: 'Message Received', value: 'message.received', description: 'Incoming message from a user (all channels)' },
					{ name: 'Message Sent', value: 'message.sent', description: 'Message accepted by Meta (WhatsApp only)' },
				],
			},
			{
				displayName: 'Webhook Secret',
				name: 'webhook_secret',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				description: 'New HMAC-SHA256 secret (max 64 characters). Auto-generated if URL is set and secret is omitted.',
			},
			{
				displayName: 'Webhook URL',
				name: 'webhook_url',
				type: 'string',
				default: '',
				placeholder: 'https://your-n8n.example.com/webhook/…',
				description: 'New webhook URL for this channel. Must be HTTPS and externally reachable; explicit ports are supported, loopback addresses are rejected.',
			},
],
	},
];
