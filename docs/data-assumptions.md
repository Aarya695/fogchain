# Synthetic data and operational assumptions

## Data policy

The logistics entities in this repository are synthetic, generated from an explicit seed, and are not carrier, customer, or company records. Source provenance is attached to the scenario, facilities, vehicles, departures, and shipments. Changing a scenario assumption must not be described as a measured operational fact.

The canonical case is a hand-worked teaching/demo scenario from the master specification. The inputs below that were not present in the worked example are labeled as synthetic assumptions:

- 30 individual shipments: 10 ready, 5 inbound urgent, and 15 inbound standard.
- Each shipment weighs 100 kg. This is a modelling convenience; the master case did not specify shipment weights.
- The scheduled inbound arrival is 08:30 IST. Transfer/unload takes 15 minutes; outbound loading takes 15 minutes; transit takes 120 minutes.
- The primary vehicle is assigned a synthetic 4,000 kg capacity. The confirmed spare is assigned a synthetic 2,000 kg capacity, enough for the 20 inbound shipments under this assumption.
- The primary vehicle may use 15-minute departure variants from 09:00 through 12:00. The confirmed spare's candidate departure is 11:00.
- The origin has two synthetic loading docks; the destination has one receiving dock. Opening windows are model assumptions, not facility records.
- Cost policy assumptions for the canonical case: ₹8 per hold minute, ₹1,800 spare activation, ₹300 per late shipment, ₹600 per unassigned shipment, and a ₹3,000 incremental operating-spend cap. These are illustrative rupee values, not market prices or damages.
- The default estimate is a 120-minute inbound delay. Realized delay is carried only in the separate evaluation fixture and is not included in the planning scenario.

The seeded larger scenario generator creates 100 shipments by default, three explicitly fictional hubs, eight vehicles, and bounded time windows, capacities, costs, and delay values. Its generator source and version, random seed, assumptions, and scenario content are reproducible. Vehicle, cargo and weather values are not presented as observed records.

## Weather separation

The Open-Meteo adapter accepts coordinates from its caller; it does not invent or infer a warehouse location. Returned forecast fields remain weather context only. No visibility-to-road-speed multiplier is built into the optimizer. Observed, forecast, cached, and synthetic weather must remain distinct in user-facing output.
