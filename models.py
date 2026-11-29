from dataclasses import dataclass, field
from typing import Dict, List


@dataclass
class Parcel:
    parcel_id: str
    priority: int
    deadline_hr: float
    weight_kg: int
    value: int
    destination: str


@dataclass
class TripPlan:
    sorted_parcels: List[Parcel]
    selected_parcels: List[Parcel]
    max_dp_value: int
    total_weight_kg: int
    route_nodes: List[str]
    total_route_cost: float
    timings_ms: Dict[str, float] = field(default_factory=dict)
