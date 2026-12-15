# Nigeria geography snapshot provenance

Vendored snapshot: `nigeria-geography.json`, seeded offline by `apps/api/prisma/seed.mjs`. No runtime call to the source API is made by the seed.

Source: Open Admin Data Nigeria (Open Admin Data), administrative hierarchy levels state, LGA and ward.

- API base: `https://api.openadmindata.org/api/v1/ng/`
- Country endpoint: `https://api.openadmindata.org/api/v1/countries/ng.json`
- State level: `https://api.openadmindata.org/api/v1/ng/state.json`
- LGA level: `https://api.openadmindata.org/api/v1/ng/lga.json`
- Ward level: `https://api.openadmindata.org/api/v1/ng/ward.json`
- Licence: CC BY 4.0 (Open Admin Data licence page: `https://openadmindata.org/license`). Attribution to Open Admin Data is required and recorded here.
- Retrieved: 2026-12-15
- SHA-256 of the raw level payloads as retrieved (recorded in the snapshot `source.rawSha256` block): state `003ac821c88085b62557d9f3e5eed7818236acd0afe624120dc275f4b0edaec7`, lga `8108c364f4a8099b0222d4965207ebc36f173ae39539a544b49e34241029ace4`, ward `29afe77bd251937f7cb3aba8c888b67d0e162476081ebca57551ba92eef160df`.

## Counts reconciled against the source at retrieval

- States (state level records): 37, being 36 states plus the Federal Capital Territory (source code NG015, slug `fct`, flagged `isFederalCapital`).
- LGAs: 774, every LGA linked to exactly one state level parent. Per state counts range from 6 to 44.
- Wards: 8,799, matching the source total exactly, every ward linked to exactly one LGA.
- No orphans in either direction at source level, and no duplicate source codes.

Variance note: 7 LGAs have no ward records in the source snapshot (Abadam NG008001 in Borno, Bassa NG023004 in Kogi, Ifelodun NG024005 and Irepodun NG024009 in Kwara, Nasarawa NG020031 in Nasarawa, Obi NG007014 in Benue, Surulere NG025020 in Lagos). The remaining 767 LGAs carry between 10 and 30 wards each. Nothing was invented to fill those gaps; they are recorded here as an explicit source variance.

## Field mapping

- `sourceCode` preserves the source `id` verbatim (states e.g. NG001, LGAs e.g. NG001001, wards e.g. NG001001_eziama). It is the stable external identifier used for idempotent upserts.
- `name` is the source `name_en`.
- `slug` is lowercase kebab-case of `name_en`, unique for states, unique within state for LGAs, and unique within LGA for wards, with one exception: the FCT state slug is `fct`.
- `stateSourceCode` on LGAs and `lgaSourceCode` on wards are the source `parent_id` values.
- `latitude` and `longitude` are the source `lat` and `lon` centroid values, stored nullable and unused by any money or profile logic.

Boundary geometry is not part of this snapshot. The `boundaries` table geo columns exist (MultiPolygon, SRID 4326, GiST indexed, nullable) for the later maps task to load geometry files against.
