import os
import random
import matplotlib.pyplot as plt

from main import plan_delivery_trip
from models import Parcel


def run_benchmarks():
    random.seed(42)
    sizes = [10, 25, 50, 100, 200, 350, 500]
    capacity_kg = 35
    sort_times, dp_times, route_times = [], [], []

    print(f"{'N Parcels':<12} {'MergeSort (ms)':<16} {'Knapsack DP (ms)':<18} {'Dijkstra+TSP (ms)':<18}")
    print("-" * 66)

    for n in sizes:
        nodes = ["Depot"] + [f"N{i}" for i in range(min(n, 80))]
        graph = {nd: [] for nd in nodes}
        for i in range(len(nodes)):
            for j in range(i + 1, min(len(nodes), i + 5)):
                w = float(random.randint(1, 20))
                graph[nodes[i]].append((nodes[j], w))
                graph[nodes[j]].append((nodes[i], w))

        parcels = [
            Parcel(
                parcel_id=f"PKT-{i}",
                priority=random.randint(1, 10),
                deadline_hr=round(random.uniform(1.0, 12.0), 1),
                weight_kg=random.randint(1, 8),
                value=random.randint(20, 200),
                destination=nodes[1 + (i % (len(nodes) - 1))],
            )
            for i in range(n)
        ]

        plan = plan_delivery_trip(parcels, graph, "Depot", capacity_kg)
        s_ms = plan.timings_ms["merge_sort_ms"]
        d_ms = plan.timings_ms["knapsack_dp_ms"]
        r_ms = plan.timings_ms["routing_ms"]

        sort_times.append(s_ms)
        dp_times.append(d_ms)
        route_times.append(r_ms)
        print(f"{n:<12} {s_ms:<16.4f} {d_ms:<18.4f} {r_ms:<18.4f}")

    base = os.path.dirname(os.path.abspath(__file__))
    charts_dir = os.path.join(base, "charts")
    os.makedirs(charts_dir, exist_ok=True)
    chart_path = os.path.join(charts_dir, "runtime_comparison.png")

    plt.figure(figsize=(9, 5))
    plt.plot(sizes, sort_times, marker="o", linewidth=2, label="Merge Sort O(n log n)")
    plt.plot(sizes, dp_times, marker="s", linewidth=2, label="0/1 Knapsack DP O(n * W)")
    plt.plot(sizes, route_times, marker="^", linewidth=2, label="Dijkstra + Nearest-Neighbor TSP")
    plt.title("Mini-Courier Planner: Algorithmic Runtime Scaling")
    plt.xlabel("Number of Parcels (n)")
    plt.ylabel("Execution Time (ms)")
    plt.grid(True, linestyle="--", alpha=0.6)
    plt.legend()
    plt.tight_layout()
    plt.savefig(chart_path, dpi=200)
    print("\nSaved runtime chart to: charts/runtime_comparison.png")


if __name__ == "__main__":
    run_benchmarks()
