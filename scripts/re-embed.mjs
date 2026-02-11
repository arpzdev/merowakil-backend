/**
 * Re-embedding migration script
 *
 * Reads extracted data from extracted_data.json, generates new embeddings
 * using transformers.js (Xenova/all-mpnet-base-v2), deletes the old
 * ChromaDB collection, and creates a new one with fresh embeddings.
 *
 * Usage: node scripts/re-embed.mjs
 */

import { ChromaClient } from 'chromadb';
import { SentenceTransformersEmbeddingFunction } from '@chroma-core/sentence-transformer';
import { readFileSync } from 'fs';

const COLLECTION_NAME = 'nepali_supreme_court_cases_batch_v2';
const MODEL_NAME = 'Xenova/all-mpnet-base-v2';
const BATCH_SIZE = 50; // ChromaDB add batch size
const EMBED_BATCH_SIZE = 32; // How many texts to embed at once

async function main() {
  console.log('=== Mero Wakil Re-embedding Migration ===\n');

  // 1. Load extracted data
  console.log('Loading extracted data...');
  const rawData = readFileSync('extracted_data.json', 'utf-8');
  const data = JSON.parse(rawData);
  console.log(`Loaded ${data.ids.length} documents\n`);

  // 2. Initialize embedding function
  console.log(`Initializing embedding model: ${MODEL_NAME}`);
  const embeddingFunction = new SentenceTransformersEmbeddingFunction({
    modelName: MODEL_NAME,
    normalizeEmbeddings: true,
  });

  // Warm up the model with a test embedding
  console.log('Warming up model...');
  const testEmb = await embeddingFunction.generate(['test']);
  console.log(`Model ready. Embedding dimension: ${testEmb[0].length}\n`);

  // 3. Generate embeddings for all documents
  console.log(`Generating embeddings for ${data.documents.length} documents...`);
  const allEmbeddings = [];
  const startTime = Date.now();

  for (let i = 0; i < data.documents.length; i += EMBED_BATCH_SIZE) {
    const batch = data.documents.slice(i, i + EMBED_BATCH_SIZE);
    const embeddings = await embeddingFunction.generate(batch);
    allEmbeddings.push(...embeddings);

    const progress = Math.min(i + EMBED_BATCH_SIZE, data.documents.length);
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    const rate = (progress / parseFloat(elapsed)).toFixed(0);
    process.stdout.write(
      `\r  Progress: ${progress}/${data.documents.length} (${((progress / data.documents.length) * 100).toFixed(1)}%) - ${elapsed}s elapsed - ${rate} docs/s`
    );
  }

  const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`\nEmbedding complete in ${totalTime}s\n`);

  // 4. Connect to ChromaDB and delete old collection
  console.log('Connecting to ChromaDB...');
  const client = new ChromaClient({ path: 'http://localhost:8000' });

  console.log(`Deleting old collection: ${COLLECTION_NAME}`);
  try {
    await client.deleteCollection({ name: COLLECTION_NAME });
    console.log('Old collection deleted.\n');
  } catch (e) {
    console.log('No existing collection to delete (or error):', e.message, '\n');
  }

  // 5. Create new collection with embedding function
  console.log(`Creating new collection: ${COLLECTION_NAME}`);
  const collection = await client.createCollection({
    name: COLLECTION_NAME,
    embeddingFunction,
    metadata: { 'hnsw:space': 'cosine' },
  });
  console.log('Collection created.\n');

  // 6. Insert data in batches
  console.log(`Inserting ${data.ids.length} documents in batches of ${BATCH_SIZE}...`);
  const insertStart = Date.now();

  for (let i = 0; i < data.ids.length; i += BATCH_SIZE) {
    const end = Math.min(i + BATCH_SIZE, data.ids.length);
    await collection.add({
      ids: data.ids.slice(i, end),
      documents: data.documents.slice(i, end),
      metadatas: data.metadatas.slice(i, end),
      embeddings: allEmbeddings.slice(i, end),
    });

    const elapsed = ((Date.now() - insertStart) / 1000).toFixed(1);
    process.stdout.write(
      `\r  Inserted: ${end}/${data.ids.length} (${((end / data.ids.length) * 100).toFixed(1)}%) - ${elapsed}s`
    );
  }

  const insertTime = ((Date.now() - insertStart) / 1000).toFixed(1);
  console.log(`\nInsertion complete in ${insertTime}s\n`);

  // 7. Verify
  console.log('Verifying...');
  const count = await collection.count();
  console.log(`Collection document count: ${count}`);

  // Test query
  console.log('\nTest query: "habeas corpus family rights"');
  const results = await collection.query({
    queryTexts: ['habeas corpus family rights'],
    nResults: 3,
    include: ['distances', 'metadatas', 'documents'],
  });

  for (let i = 0; i < results.ids[0].length; i++) {
    console.log(`  ${i + 1}. ID: ${results.ids[0][i]} | Distance: ${results.distances[0][i].toFixed(4)} | Case: ${results.metadatas[0][i].case_id}`);
    console.log(`     Doc: ${results.documents[0][i]?.substring(0, 80)}...`);
  }

  // Dispose embedding model
  await embeddingFunction.dispose();

  console.log('\n=== Migration Complete ===');
}

main().catch((e) => {
  console.error('\nFatal error:', e);
  process.exit(1);
});
