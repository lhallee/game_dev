"""
Makes climate.bin from the ERA5 climatology that WeatherBench 2 publishes.

    pip install numpy numcodecs
    python bake-climate.py            writes climate.bin next to this file

Only needed if the data should change. Source and license: see README.md.

Each value over the year is stored as a mean plus one or two sine waves, so any
day can be read without storing twelve months. The grid is 1.5 degrees.
"""
import json, os, ssl, struct, sys, time, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.environ.get('ERA5_CACHE', os.path.join(HERE, '../../../.cache/era5'))
BASE = ('https://storage.googleapis.com/weatherbench2/datasets/era5-hourly-climatology/'
        '1990-2019_6h_240x121_equiangular_with_poles_conservative.zarr/')
LON, LAT = 240, 121
MONTHS = np.array([31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])


def get(path):
    for attempt in range(5):
        try:
            return urllib.request.urlopen(BASE + path, timeout=60).read()
        except Exception:
            if attempt == 4:
                raise
            time.sleep(1 + attempt * 2)


def monthly(name):
    """Mean by hour of day (4) and month (12)."""
    from numcodecs import Blosc
    path = os.path.join(CACHE, f'era5_{name}.npy')
    if os.path.exists(path):
        return np.load(path)
    month = np.repeat(np.arange(12), MONTHS)
    total = np.zeros((4, 12, LON, LAT))

    def chunk(i):
        return i, np.frombuffer(Blosc().decode(get(f'{name}/0.{i}.0.0')), '<f4').reshape(4, 30, LON, LAT)

    with ThreadPoolExecutor(6) as pool:
        for i, a in pool.map(chunk, range(13)):
            for k in range(30):
                if i * 30 + k < 366:
                    total[:, month[i * 30 + k]] += np.nan_to_num(a[:, k])
    total /= MONTHS[None, :, None, None]
    os.makedirs(CACHE, exist_ok=True)
    np.save(path, total.astype(np.float32))
    return total


def waves(m, harmonics):
    """Least-squares mean and harmonics of twelve monthly values. Shape: (1 + 2 * harmonics, lon, lat)."""
    middle = (np.cumsum(MONTHS) - MONTHS / 2) / 366 * 2 * np.pi
    basis = [np.ones(12)]
    for h in range(1, harmonics + 1):
        basis += [np.cos(h * middle), np.sin(h * middle)]
    coef, *_ = np.linalg.lstsq(np.stack(basis, 1), m.reshape(12, -1), rcond=None)
    fit = (np.stack(basis, 1) @ coef).reshape(m.shape)
    return coef.reshape(-1, LON, LAT), np.sqrt(np.mean((fit - m) ** 2))


def main():
    t = monthly('2m_temperature') - 273.15
    p = monthly('surface_pressure').mean((0, 1))
    msl = monthly('mean_sea_level_pressure').mean((0, 1))
    # Height of the model's own ground, from how much thinner the air is than at sea level.
    kelvin = t.mean((0, 1)) + 273.15
    elevation = (kelvin / 0.0065) * ((msl / p) ** 0.190263 - 1)
    fields = [
        ('temperature', t.mean(0), 2),
        # Six-hourly means miss the peaks of the daily cycle by about a seventh.
        ('dayRange', (t.max(0) - t.min(0)) * 1.15, 1),
        ('rain', monthly('total_precipitation_24hr').mean(0) * 1000, 2),
        ('dryDays', monthly('total_precipitation_24hr_seeps_dry_fraction').mean(0), 1),
        ('cloud', monthly('total_cloud_cover').mean(0), 1),
        ('windSpeed', monthly('10m_wind_speed').mean(0), 1),
        ('windEast', monthly('10m_u_component_of_wind').mean(0), 1),
        ('windNorth', monthly('10m_v_component_of_wind').mean(0), 1),
    ]
    header, body = [], []
    for name, m, h in fields:
        coef, error = waves(m, h)
        scales = []
        for c in coef:
            scale = max(1e-6, np.abs(c).max() / 127)
            q = np.clip(np.round(c / scale), -127, 127).astype(np.int8).T  # row per latitude
            body.append(np.diff(q, axis=1, prepend=0).astype(np.int8).tobytes())
            scales.append(round(float(scale), 7))
        header.append({'name': name, 'scales': scales})
        print(f'{name}: {len(scales)} terms, fit error {error:.3f}')
    e = np.clip(np.round(elevation / 25), -20, 235).astype(np.int16).T
    body.append(np.diff(e, axis=1, prepend=0).astype('<i2').tobytes())
    head = json.dumps({'lon': LON, 'lat': LAT, 'step': 1.5, 'fields': header, 'elevationScale': 25}, separators=(',', ':')).encode()
    data = zlib.compress(struct.pack('<I', len(head)) + head + b''.join(body), 9)
    with open(os.path.join(HERE, 'climate.bin'), 'wb') as f:
        f.write(data)
    print(f'climate.bin: {len(data) / 1024:.0f} KB')


if __name__ == '__main__':
    main()
