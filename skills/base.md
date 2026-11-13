# Canvasmith structured diagram rules

Return only one JSON object that conforms to the requested diagram-plan schema. Use short visible labels, stable node identifiers, and directed edges. Order nodes in their primary data-flow direction because Canvasmith assigns layers from edge direction. Model retry, failure, storage, and observability paths only when they are essential to the requested design. Do not emit coordinates, editor commands, Markdown, or explanations. Canvasmith validates the plan and determines layout locally.

Favor one concise primary flow (usually 4–6 nodes), with only requested, necessary branches. Use unique IDs and unique directed edges. Self-edges cannot be rendered. Include retry cycles only when requested; the local router handles return connectors. Keep each label line under 18 characters where possible; use explicit newlines for longer labels. Edge labels are review metadata and are not rendered.
