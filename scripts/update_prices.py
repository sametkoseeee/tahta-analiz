"""Seans içi fiyat güncellemesi: tüm hisselerin son fiyatını Yahoo'dan tek toplu istekle
çekip Supabase'teki `prices` tablosuna yazar. GitHub Actions'ta 15 dakikada bir çalışır
(.github/workflows/fiyat.yml). Yahoo fiyatları ~15 dakika gecikmelidir.

Kullanım:
    python scripts/update_prices.py            # Supabase'e yazar (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    python scripts/update_prices.py --dry-run  # yalnızca ekrana yazar
"""
import json
import math
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests
import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"


def tickers():
    index = DATA / "companies.json"
    if index.exists():
        return [c["code"] for c in json.loads(index.read_text(encoding="utf-8"))["companies"]]
    return json.loads((DATA / "tickers.json").read_text(encoding="utf-8"))


def num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) or math.isinf(f) else f


def stored_closes(code):
    """Gece güncellemesinin kaydettiği resmi günlük kapanışlar ({tarih: kapanış}); yoksa boş."""
    path = DATA / "companies" / f"{code}.json"
    try:
        return {p["d"]: p["c"] for p in json.loads(path.read_text(encoding="utf-8")).get("prices", [])[-10:]}
    except (OSError, ValueError, KeyError, TypeError):
        return {}


def fetch_quotes(codes):
    df = yf.download(
        [f"{c}.IS" for c in codes],
        period="5d",
        interval="1d",
        group_by="ticker",
        auto_adjust=False,
        threads=True,
        progress=False,
    )
    # Yahoo'nun günlük çubuklarında bazen koca bir işlem günü tümüyle eksik oluyor (2 Kasım ve 30 Kasım 2026:
    # değişim cuma kapanışına göre hesaplandı, GZNMI iki tavanı tek günde +%21 gösterdi). Saatlik çubuklarda
    # o gün bulunuyor; eksik günün kapanışı için son saatlik çubuk kullanılır (tek toplu istek).
    try:
        hourly = yf.download(
            [f"{c}.IS" for c in codes],
            period="5d",
            interval="60m",
            group_by="ticker",
            auto_adjust=False,
            threads=True,
            progress=False,
        )
    except Exception as e:  # saatlik veri yalnızca yedek; alınamazsa eski davranış sürer
        print("saatlik veri alınamadı:", e)
        hourly = None
    now = datetime.now(timezone.utc).isoformat()
    rows = []
    for code in codes:
        sym = f"{code}.IS"
        if sym not in df.columns.get_level_values(0):
            continue
        closes = df[sym]["Close"].dropna()
        if closes.empty:
            continue
        price = num(closes.iloc[-1])
        day = closes.index[-1].strftime("%Y-%m-%d")
        # Önceki kapanış gece verisinden: Yahoo'nun bu toplu isteğinde bazen koca bir gün eksik oluyor
        # (2 Kasım 2026 hiç yoktu, değişim cuma kapanışına göre çıktı) ve saatlik çubuklar resmi kapanışı tutmuyor.
        # Gece verisi yoksa ya da eskiyse Yahoo'nun bir önceki çubuğuna düşülür.
        older = {d: c for d, c in stored_closes(code).items() if d < day}
        yahoo_prev_day = closes.index[-2].strftime("%Y-%m-%d") if len(closes) > 1 else ""
        hourly_prev = {}
        if hourly is not None and sym in hourly.columns.get_level_values(0):
            hc = hourly[sym]["Close"].dropna()
            for ts, c in hc.items():  # her gün için son saatlik çubuk
                d = ts.strftime("%Y-%m-%d")
                if d < day:
                    hourly_prev[d] = c
        hourly_day = max(hourly_prev) if hourly_prev else ""
        # En yeni günün kapanışı alınır. Aynı gün birden çok kaynakta varsa önce Yahoo günlük çubuğu (resmi kapanış),
        # sonra gece verisi, en son saatlik çubuk. Gece verisi tek başına güvenilmez: GitHub zamanlayıcısı 1 Aralık 2026'da
        # 15 saat gecikip seans içinde çalıştı ve sabahki fiyatı günün kapanışı diye kaydetti (IEYHO +%22 göründü).
        stored_day = max(older) if older else ""
        latest = max(yahoo_prev_day, stored_day, hourly_day)
        if latest and latest == yahoo_prev_day:
            prev = num(closes.iloc[-2])
        elif latest and latest == stored_day:
            prev = num(older[stored_day])
        elif latest:
            prev = num(hourly_prev[hourly_day])
        else:
            prev = None
        # Bedelsiz / bölünme günü Yahoo önceki kapanışı düzeltmeden verebilir (günlük sınır %10)
        if price and prev and not 0.8 <= price / prev <= 1.25:
            prev = None
        if price is None:
            continue
        vol = num(df[sym]["Volume"].dropna().iloc[-1]) if not df[sym]["Volume"].dropna().empty else None
        rows.append({
            "code": code,
            "price": round(price, 4),
            "prev_close": round(prev, 4) if prev else None,
            "change": round((price - prev) / prev, 6) if prev else None,
            "volume": int(vol) if vol is not None else None,
            "updated_at": now,
        })
    return rows


def upsert(rows):
    url = os.environ["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/") + "/rest/v1/prices"
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    for i in range(0, len(rows), 500):
        r = requests.post(url, headers=headers, data=json.dumps(rows[i:i + 500]), timeout=60)
        if r.status_code >= 300:
            raise RuntimeError(f"Supabase {r.status_code}: {r.text[:300]}")


def main():
    codes = tickers()
    rows = fetch_quotes(codes)
    print(f"{len(rows)}/{len(codes)} hissenin fiyatı alındı")
    if not rows:
        sys.exit(1)
    if "--dry-run" in sys.argv:
        for r in rows[:5]:
            print(r)
        return
    upsert(rows)
    print("Supabase'e yazıldı")


if __name__ == "__main__":
    main()
