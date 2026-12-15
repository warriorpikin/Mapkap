# @kampusone/map-engine

Platform-neutral campus mapping engine used by KampusOne Maps (web) and intended for the KampusOne mobile app (React Native). It has no runtime dependencies and makes no DOM, React or MapLibre imports.

```ts
import { loadRegistry, getUniversity, getCampus, loadCampus, buildCampusIndexes } from '@kampusone/map-engine';

const registry = await loadRegistry('/data', fetch);
const uni = getUniversity(registry, 'uniben')!;
const campus = getCampus(uni, 'ugbowo');

const loaded = await loadCampus(uni, campus, { dataBaseUrl: '/data', fetcher: fetch });
const { landmarks, search, router } = buildCampusIndexes(loaded);

const [hit] = search.search('fac of eng');
const result = router.route(start, hit.landmark.coordinate, 'walk', hit.landmark.name);
if (result.ok) console.log(result.route.distance, result.route.steps);
```

See `../../docs/ARCHITECTURE.md` for the module map and the rendering contract.

```bash
npm test          # vitest
npm run typecheck
```
