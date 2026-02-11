"""
Mero Wakil — GPU-Accelerated Re-embedding Script (Google Colab)

Generates embeddings for all 8,460 case chunks using sentence-transformers
with GPU acceleration (CUDA). Outputs a JSON file with pre-computed embeddings
to be imported into ChromaDB locally.

Instructions:
  1. Open Google Colab (https://colab.research.google.com)
  2. Set runtime to GPU: Runtime > Change runtime type > T4 GPU
  3. Upload extracted_data.json when prompted
  4. Run all cells
  5. Download the output file (embedded_data.json)
"""

# === Cell 1: Install dependencies ===
# !pip install sentence-transformers -q

# === Cell 2: Upload extracted_data.json ===
from google.colab import files
import json
import time

print("Upload extracted_data.json from your project root...")
uploaded = files.upload()

filename = list(uploaded.keys())[0]
print(f"\nLoaded file: {filename} ({len(uploaded[filename]) / 1024 / 1024:.1f} MB)")

with open(filename, "r", encoding="utf-8") as f:
    data = json.load(f)

print(f"Documents: {len(data['ids'])}")
print(f"Sample ID: {data['ids'][0]}")
print(f"Sample metadata: {json.dumps(data['metadatas'][0], indent=2)}")

# === Cell 3: Initialize model on GPU ===
import torch
from sentence_transformers import SentenceTransformer

device = "cuda" if torch.cuda.is_available() else "cpu"
print(f"Device: {device}")
if device == "cuda":
    print(f"GPU: {torch.cuda.get_device_name(0)}")
    print(f"VRAM: {torch.cuda.get_device_properties(0).total_mem / 1024**3:.1f} GB")

model = SentenceTransformer("sentence-transformers/all-mpnet-base-v2", device=device)
print(f"\nModel loaded: all-mpnet-base-v2")
print(f"Embedding dimension: {model.get_sentence_embedding_dimension()}")

# === Cell 4: Generate embeddings ===
print(f"\nEmbedding {len(data['documents'])} documents...")
start = time.time()

# sentence-transformers handles batching internally
# batch_size=128 is good for T4 GPU (16GB VRAM), reduce if OOM
embeddings = model.encode(
    data["documents"],
    batch_size=128,
    show_progress_bar=True,
    normalize_embeddings=True,  # Required for cosine similarity
    device=device,
)

elapsed = time.time() - start
print(f"\nDone in {elapsed:.1f}s ({len(data['documents']) / elapsed:.0f} docs/s)")
print(f"Embeddings shape: {embeddings.shape}")

# === Cell 5: Verify with a test query ===
import numpy as np

query = "land dispute between siblings"
query_embedding = model.encode([query], normalize_embeddings=True, device=device)[0]

# Compute cosine distances (1 - cosine_similarity) to match ChromaDB's cosine distance
similarities = np.dot(embeddings, query_embedding)
distances = 1 - similarities

# Get top 5
top_indices = np.argsort(distances)[:5]

print(f'\nTest query: "{query}"')
print(f"{'Rank':<6} {'Case ID':<12} {'Distance':<12} {'Preview'}")
print("-" * 80)
for rank, idx in enumerate(top_indices, 1):
    case_id = data["metadatas"][idx]["case_id"]
    dist = distances[idx]
    preview = data["documents"][idx][:80].replace("\n", " ")
    print(f"{rank:<6} {case_id:<12} {dist:<12.4f} {preview}...")

relevant = np.sum(distances <= 0.3)
print(f"\nChunks with distance <= 0.3: {relevant} / {len(distances)}")

# === Cell 6: Save and download ===
# Convert numpy arrays to lists for JSON serialization
output = {
    "ids": data["ids"],
    "documents": data["documents"],
    "metadatas": data["metadatas"],
    "embeddings": embeddings.tolist(),
}

output_filename = "embedded_data.json"
print(f"\nSaving to {output_filename}...")
with open(output_filename, "w", encoding="utf-8") as f:
    json.dump(output, f)

import os

file_size = os.path.getsize(output_filename) / 1024 / 1024
print(f"File size: {file_size:.1f} MB")
print(f"Downloading {output_filename}...")

files.download(output_filename)
print("\nDone! Transfer this file to your merowakil-backend project root.")
