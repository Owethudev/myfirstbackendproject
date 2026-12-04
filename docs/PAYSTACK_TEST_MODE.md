# Paystack test mode for group contributions

Group contributions use Paystack's hosted checkout in **test mode only**. The backend rejects configuration unless `PAYSTACK_ENVIRONMENT=test` and both credentials have Paystack's test-key prefixes (`pk_test_` and `sk_test_`). It calls only Paystack's documented HTTPS API at `https://api.paystack.co`; the endpoint cannot be overridden. Live keys and live transactions are unsupported. Paystack uses its test keys with this API host to simulate transactions; it does not use a separate sandbox hostname.

## Configuration

Set these values in the backend environment. Keep the secret key server-side; never add it to Vite variables, source control, logs, or a browser request.

```dotenv
PAYSTACK_ENVIRONMENT=test
PAYSTACK_PUBLIC_KEY=pk_test_your_test_public_key
PAYSTACK_SECRET_KEY=sk_test_your_test_secret_key
FRONTEND_URL=https://your-snpl-frontend.example
```

The public key is checked to ensure the configured key pair is test-only. The hosted checkout API call uses the secret key on the backend. A missing or mismatched configuration disables payment initiation and verification.

## Flow and safety

1. An approved group member submits an amount and idempotency key.
2. The backend creates a pending `PAYSTACK_TEST` contribution and asks Paystack to initialize a hosted checkout. The group balance remains unchanged.
3. The browser redirects to Paystack's HTTPS checkout page. The page in SNPL labels this as Paystack TEST mode and says no real money is collected.
4. On return, the signed-in browser sends the reference to SNPL. The backend independently verifies the transaction with Paystack and checks the reference, success status, exact amount, ZAR currency, group and member metadata before crediting the virtual group balance. Pending or ongoing Paystack statuses remain pending and can be checked again; they are not treated as payment failures.
5. The balance update and contribution completion are committed atomically, capped at the group target, and audited. Duplicate verification does not credit twice. Failed or abandoned test transactions do not change the group balance.

SNPL does not collect or store card details. No callback query value alone is trusted as proof of payment. Only the backend Paystack verification response can complete a contribution. See Paystack's [transaction initialization](https://paystack.com/docs/api/transaction/) and [verification guidance](https://paystack.com/docs/payments/verify-payments/). This is a practice integration against Paystack's sandbox; it does not enable production payments.

## Testing

The automated tests stub the Paystack HTTP responses; they do not initiate a real sandbox transaction or send a charge. Run:

```powershell
npm --prefix backend test
npm --prefix frontend/myfullstack test -- --run src/components/GroupDetailsPage.test.tsx
npm --prefix frontend/myfullstack run lint
npm --prefix frontend/myfullstack run build
```

For manual sandbox practice, sign in as an approved group member, open the contribution dialog, confirm the Paystack TEST labels, and continue to the hosted checkout. Use only [test payment details from Paystack](https://paystack.com/docs/payments/test-payments/). After returning to the group, confirm that SNPL displays the server-verified test result and updated virtual balance. Do not use live card details or live keys.
