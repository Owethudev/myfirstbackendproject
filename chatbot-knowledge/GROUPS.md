# SNPL Groups

**Verification:** VERIFIED against current group pages and backend group workflows on 4 December 2026.

SNPL Groups are for people who want to collaborate and, for example, share the cost of developer tools such as AI subscriptions. Groups have a target amount and member capacity. A group includes a virtual balance maintained by SNPL PORT; this is not a bank account, wallet, or real-money balance.

## Discover and join

1. Open **Groups**. Guests can browse public groups and view public group details.
2. Use **Discover groups** to browse, search, filter, and move through results. Signed-in users can also open **My groups** to see groups they belong to.
3. Sign in and verify the account to request to join a group. A request waits for the owner to approve or reject it. Pending requests do not make the requester a member.
4. If a verified SNPL PORT user is invited, they can accept or reject the invitation. Accepting a valid invitation adds them to the group; the owner does not need to approve them again.

The group creator is the owner and first member. Owners can review membership requests and manage invitations. Group capacity applies to approved/active members.

## Create a group

Sign in with a verified account and choose **Create group** from the Groups page. Provide a name, category, target amount in ZAR, and maximum member count; description is optional. SNPL PORT creates the associated virtual group account, which starts at **R0.00**. No bank account is opened.

## Contributions and Paystack

Approved members can practice a contribution through Paystack **TEST** checkout. SNPL PORT labels the flow as test mode and verifies the result with Paystack before changing the group's virtual balance. Test keys and simulated test transactions are required. This is not a live payment service: no real-money contribution is intended or supported by this application flow. Do not provide real card details. A test transaction may remain pending or fail; in that case the virtual balance is not credited.

The feature's behavior depends on the Paystack TEST configuration and provider availability. Automated tests stub provider responses and do not make a payment.

## Group deletion

The owner can start a deletion request. If there are no contributions, the group can be deleted directly. If contributions exist, members are asked to consent; the owner is automatically counted as accepting. A declined request pauses deletion and the owner can resend it to that member. When members have accepted, refunds are attempted through the applicable Paystack test-refund flow. The group is deleted only after required refunds are confirmed processed; failed or pending refunds may require retry. In-app notices are used for member decisions and outcome updates; refund receipts are also sent by email when delivery succeeds.

Because the payment integration is test-only, these are sandbox practice outcomes and not guarantees about real funds or live refunds.

## Status and limitations

Group discovery, creation, virtual-account provisioning, membership requests, invitations, test contributions, notifications, and deletion/refund workflows are present in code. Email notices and Paystack operations depend on external service configuration and availability. Production database transaction support and production payment behavior are not established by this knowledge page.
