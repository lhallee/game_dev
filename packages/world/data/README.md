# World data

Small files that let any place on Earth work without a network. Everything else (elevation, land cover) is streamed or baked per game with `pnpm world bake`.

| File | Holds | Size | Made by | Source and license |
|---|---|---|---|---|
| `climate.bin` | Temperature, rain, cloud, and wind through the year on a 1.5 degree grid, averaged over 1990 to 2019 | 0.32 MB | `bake-climate.py` | ERA5 from the Copernicus Climate Change Service, by way of the climatology in WeatherBench 2. Free to use with credit |
| `places.bin` | 11,000 towns, mountains, bays, islands, lakes, and ruins with names, positions, and sizes | 0.28 MB | `bake-places.ts` | Natural Earth 1:10m, public domain. `landmarks.ts` adds places that it lacks |
| `waters.bin` | Lines of rivers, outlines of lakes, and which lakes are reservoirs, with the year some were filled | 0.79 MB | `bake-places.ts` | Natural Earth 1:10m, public domain |
| `../src/geo/star-catalog.ts` | The 512 brightest stars | 7 KB | `bake-stars.ts` | Hipparcos catalogue, by way of d3-celestial, © 2015 Olaf Frohn, BSD 3-Clause |

`landmarks.ts` is a plain list. Add places there that `pnpm world find` should know, then run `node packages/world/data/bake-places.ts`.

## Credits a game has to show

`earthSource(...).credits` lists them for the data a game really uses, and `src/geo/credits.ts` has the exact words. They cover:

- **Elevation**: Terrain Tiles on AWS (Mapzen/Tilezen) and the national surveys behind them.
- **Land cover** in baked packs: ESA WorldCover 2021, CC BY 4.0.
- **Climate**: ERA5, Copernicus Climate Change Service.
- **Stars**, if a game draws them from `brightStars()`: d3-celestial. Keep its license text with the game:

> Copyright (c) 2015, Olaf Frohn. All rights reserved.
>
> Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:
>
> 1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
> 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
> 3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
