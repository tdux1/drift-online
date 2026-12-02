Greenfield Global v4.1 — Voxel World Hotfix

Changes in v4.1:
- Chunk generation is queued and processed progressively (2 chunks per frame) instead of building the full 7×7 area synchronously on world entry. This reduces join-time freezes and frame spikes.
- Chunk requests are prioritized by distance to the player; stale queued chunks are discarded when the player moves.
- Spawn coordinates are applied before the initial chunk queue is created, preventing the first terrain batch from being centered on an old player position.
- Editing a block rebuilds only already-loaded neighboring chunks at chunk borders.
- Block edit Y bounds are consistent across client, server, and world snapshots: -8 through 23.
- Server validates safe integer coordinates, 3D edit reach, edit rate, and placement overlap with the player's body.
- Existing 16×16 voxel chunks, exposed-face meshing, Three.js frustum culling, six block types, break/place controls, and Global World synchronization are preserved.

Run: npm install && npm start
Then hard refresh the browser (Ctrl+F5). Replace index.html, server.js, and package.json in the repository.

Validation: client inline JavaScript syntax, server JavaScript syntax, package JSON, and ZIP integrity checked. A live browser and two-player session have not been run here.
