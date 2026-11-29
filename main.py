import json
import os
import time
from typing import Dict, List, Tuple

from graph_routing import nearest_neighbor_route
from knapsack import knapsack_select_parcels
from models import Parcel, TripPlan
from sorting import merge_sort_parcels


def plan_delivery_trip(
    parcels: List[Parcel],
    graph: Dict[str, List[Tuple[str, float]]],
    depot: str,
    capacity_kg: int,
) -> TripPlan:
    t0 = time.perf_counter()
    sorted_parcels = merge_sort_parcels(parcels)
    t1 = time.perf_counter()

    selected, max_val, _ = knapsack_select_parcels(sorted_parcels, capacity_kg)
    t2 = time.perf_counter()

    stops = [p.destination for p in selected]
    route, total_cost = nearest_neighbor_route(graph, depot, stops)
    t3 = time.perf_counter()

    return TripPlan(
        sorted_parcels=sorted_parcels,
        selected_parcels=selected,
        max_dp_value=max_val,
        total_weight_kg=sum(p.weight_kg for p in selected),
        route_nodes=route,
        total_route_cost=total_cost,
        timings_ms={
            "merge_sort_ms": (t1 - t0) * 1000,
            "knapsack_dp_ms": (t2 - t1) * 1000,
            "routing_ms": (t3 - t2) * 1000,
        },
    )


def load_dataset(filepath: str) -> Tuple[str, int, Dict[str, List[Tuple[str, float]]], List[Parcel]]:
    with open(filepath, "r", encoding="utf-8") as f:
        data = json.load(f)
    depot = data["depot"]
    capacity_kg = data["capacity_kg"]
    graph: Dict[str, List[Tuple[str, float]]] = {node: [] for node in data["nodes"]}
    for u, v, w in data["edges"]:
        graph[u].append((v, float(w)))
        graph[v].append((u, float(w)))
    parcels = [Parcel(**p) for p in data["parcels"]]
    return depot, capacity_kg, graph, parcels


if __name__ == "__main__":
    base = os.path.dirname(os.path.abspath(__file__))
    dataset_path = os.path.join(base, "datasets", "small_dataset.json")
    depot, cap, graph, parcels = load_dataset(dataset_path)
    result = plan_delivery_trip(parcels, graph, depot, cap)

    print("Sorted Parcels (Priority desc, Deadline asc):")
    for p in result.sorted_parcels:
        print(f"  {p.parcel_id} -> Dest: {p.destination}, Prio: {p.priority}, Deadline: {p.deadline_hr}h, Wt: {p.weight_kg}kg, Val: {p.value}")

    print(f"\nSelected Parcels for Trip (Capacity = {cap}kg):")
    for p in result.selected_parcels:
        print(f"  {p.parcel_id} (Dest: {p.destination}, Wt: {p.weight_kg}kg, Val: {p.value})")

    print(f"\nTotal Weight: {result.total_weight_kg}kg | Max Value: {result.max_dp_value}")
    print(f"Delivery Route: {' -> '.join(result.route_nodes)}")
    print(f"Total Route Cost: {result.total_route_cost} mins")
    print(f"Timings (ms): { {k: round(v, 4) for k, v in result.timings_ms.items()} }")
