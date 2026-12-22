# API design | /api/v1

Use JSON over same-origin HTTPS. Health and login are public. Server-side sessions use an HttpOnly cookie. Reads derive organization and warehouse scope from the session. Commands require a unique Idempotency-Key header. Reuse only for identical retries. Validation errors and conflicts roll back the entire command. HTTP 400 indicates invalid input, 401 missing authentication, 403 denied operation, 404 invisible record, 409 conflict. Clients must refresh after a conflict.

|Method and path|Contract|
|---|---|
|POST /auth/login|tenant code, login, password → scoped identity and session cookie|
|POST /auth/logout|Revoke current session|
|GET /state|Authorized organization, product, inventory, workflow and dashboard projections|
|GET /scan/:code|Resolve a QR identifier or barcode with permission checks|
|POST /:module|Create a master or workflow document, or execute an inventory operation|
|POST /approve, /receive, /dispatch and other command routes|Submit the document ID and the evidence defined for the command|
|GET /reconcile|Compare physical and reserved projections against journal and allocations|
|GET /health|Database readiness|

Workflows use stable document, line, allocation and balance IDs. Product and bin codes cannot replace permission checks. A transfer has a source and receiving bin. Inbound flows require receipt, inspection and putaway. Orders require verified picks, packing and dispatch. Material requests require employee identity, approval and allocation before confirmed issue. Hardware messages are handled by the gateway internally. ERP actions use asynchronous delivery with immutable event IDs. The implementation reference and generated OpenAPI describe exact routes and bodies.
