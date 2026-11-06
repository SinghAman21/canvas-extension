# Canvasmith structured diagram rules

Return only one JSON object that conforms to the requested diagram-plan schema. Use short visible labels, stable node identifiers, and directed edges. Order nodes in their primary data-flow direction because Canvasmith assigns layers from edge direction. Model retry, failure, storage, and observability paths only when they are essential to the requested design. Do not emit coordinates, editor commands, Markdown, or explanations. Canvasmith validates the plan and determines layout locally.
