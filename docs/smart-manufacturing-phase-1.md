# Smart Manufacturing — phase 1

## First vertical slice

Connect the shop-floor signal path already present in the project to the ERP assistant:

`PLC / robot controller → OPC UA or Modbus gateway → machine events in the ERP → site-scoped assistant analysis → operator decision`

Phase 1 gives the production assistant a read-only report of connected machines. It can inspect online/offline state, operating state, active alarm, nominal cadence, good and rejected parts over the last hour, today's stop minutes, and the active OF operation. Suggested questions are available from the Production assistant.

Supervision also shows explainable operational alerts for offline machines, active alarms, low cadence, elevated reject rate, and repeated stops. Per-machine thresholds can be configured from the connection settings. Cadence alerts wait for at least 15 minutes of observations; reject-rate alerts wait for a sample of at least 10 pieces. These are rule-based indicators, not machine-learning predictions.

The report is restricted to the authenticated user's site. The assistant must cite the time window and observed fields, distinguish simulator data from a real gateway by protocol, and treat alarms as signals rather than confirmed root-cause diagnoses. It cannot issue commands to a PLC, robot, or machine.

## Existing foundation

- `apps/passerelle-automates`: industrial gateway for OPC UA and Modbus TCP, with a virtual PLC.
- `apps/backend/src/production/iot`: signed machine-token ingestion, signal journal, machine state, alarms, counter deltas, downtime handling, and assignment to an active OF operation.
- `apps/frontend/src/pages/production/Supervision.tsx`: machine supervision, event journal, and simulator controls.
- `apps/backend/src/ai/ai.controller.ts`: predefined, read-only AI reports and confirmation-gated ERP actions.

## Next phases

1. **Validate the signal-to-ERP loop** with the virtual PLC and one real machine where available; compare PLC counts and alarms with the ERP journal.
2. **Improve anomaly indicators** using longer historical baselines (cadence drop, rising rejects, repeated short stops), with observed values and time ranges. The initial indicators are simple thresholds; evaluate precision and false alerts before introducing a statistical model.
3. **Add predictive maintenance only after collecting labeled histories** of failures, interventions, counters, and operating conditions. Evaluate false alarms and missed events before displaying risk scores.
4. **Introduce robot execution only through a separate command gateway** with allowlisted operations, machine-side safety interlocks, operator confirmation, timeouts, acknowledgements, and an auditable command journal. The current gateway is telemetry-only; this project does not yet command robots.

## Pilot acceptance measures

- signal delivery and recovery after network interruptions;
- agreement of good-part and reject counters against the controller;
- detection delay for stop and fault signals;
- precision of cadence/reject alerts once baselines are available;
- time from an observed issue to an operator's acknowledgment or action;
- no unauthorized cross-site machine data in assistant responses.

Use the simulator for product demonstrations and label its records as simulated. Do not mix simulated and real-machine results in pilot metrics.
