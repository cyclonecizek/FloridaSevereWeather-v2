"""Keep six-hour REFS snapshots and match nearby ASOS/METAR reports from IEM."""
import csv
import datetime as dt
import io
import json
from pathlib import Path
from statistics import mean
import requests

DATA = Path(__file__).resolve().parents[1] / 'public' / 'data'
HISTORY = DATA / 'history.json'
UTC = dt.timezone.utc


def records(run):
    for site, data in run['sites'].items():
        for i, valid in enumerate(run['time']):
            lead = round((dt.datetime.fromisoformat(valid+'Z') - dt.datetime.fromisoformat(run['cycle'])).total_seconds()/3600)
            if lead not in (6,12,18,24,30,36):
                continue
            def values(key):
                return [m[key][i] for m in data['members'].values() if key in m and m[key][i] is not None]
            gusts = [v * 1.94384 for v in values('wind_gusts_10m')]
            cape = values('cape')
            if len(gusts) >= 4 and cape:
                yield dict(site=site,cycle=run['cycle'],time=valid,lead=lead,
                           cape=round(mean(cape)),gust=round(mean(gusts),1),
                           p=mean(v>=35 for v in gusts),members=len(gusts))


def observations(pending, now):
    start = min(dt.datetime.fromisoformat(r['time']+'Z') for r in pending)-dt.timedelta(hours=1)
    params = dict(station=sorted(set(r['site'] for r in pending)),data=['sknt','gust'],
                  tz='Etc/UTC',format='onlycomma',latlon='no',missing='M',report_type=[3,4])
    for n, date in enumerate([start,now+dt.timedelta(days=1)],1):
        for unit in ('year','month','day'):
            params[unit+str(n)] = getattr(date,unit)
    response = requests.get('https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py', params=params,timeout=60)
    response.raise_for_status()
    by_site = {}
    for row in csv.DictReader(io.StringIO(response.text)):
        if not row.get('valid'):
            continue
        try:
            valid = dt.datetime.fromisoformat(row['valid']).replace(tzinfo=UTC)
            wind = max(float(row[k]) for k in ['sknt','gust'] if row.get(k) not in (None,'','M'))
            by_site.setdefault(row['station'],[]).append((valid,wind))
        except ValueError:
            continue
    for r in pending:
        valid = dt.datetime.fromisoformat(r['time']+'Z')
        winds = [v for t,v in by_site.get(r['site'],[]) if abs((t-valid).total_seconds())<=1800]
        if winds:
            r.update(wind=max(winds),event=int(max(winds)>=35))
    print('Matched',sum('event' in r for r in pending),'of',len(pending),'pending forecasts')


def main():
    now = dt.datetime.now(UTC)
    data = json.loads(HISTORY.read_text()) if HISTORY.exists() else []
    key = lambda r: (r['cycle'],r['site'],r['time'])
    rows = {key(r):r for r in data if now-dt.datetime.fromisoformat(r['cycle']) < dt.timedelta(days=90)}
    for r in records(json.loads((DATA/'refs.json').read_text())):
        if key(r) not in rows or rows[key(r)]['members']<r['members']:
            rows[key(r)] = r
    pending = [r for r in rows.values() if 'event' not in r and
               dt.timedelta(hours=2)<now-dt.datetime.fromisoformat(r['time']+'Z')<dt.timedelta(days=4)]
    if pending:
        try:
            observations(pending,now)
        except requests.RequestException as e:
            print('Observations unavailable, retry on next run',e)
    HISTORY.write_text(json.dumps(sorted(rows.values(),key=key),separators=(',',':')))


if __name__ == '__main__':
    main()
