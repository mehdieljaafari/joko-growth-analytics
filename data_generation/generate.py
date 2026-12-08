"""
Joko — dataset simulé v2 (export d'un entrepôt de données analytique).
Données 100 % fictives. Graine fixe => reproductible.
Toutes les dates/heures sont en UTC sauf mention contraire.
"""
import numpy as np, pandas as pd, sqlite3, os

rng = np.random.default_rng(7)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
os.makedirs(OUT, exist_ok=True)

START, END = pd.Timestamp("2024-01-01"), pd.Timestamp("2026-11-30")
EXTRACT = pd.Timestamp("2026-12-01 06:00:00")          # date d'extraction de l'entrepôt
DAYS = pd.date_range(START, END, freq="D"); ND = len(DAYS)
TZ = {"FR": 1, "US": -5}                                 # décalage simplifié (sans heure d'été)
def D(s): return pd.Timestamp(s)
def di(ts): return (pd.Timestamp(ts) - START).days

US_LAUNCH, BANK_LAUNCH, ALERT_LAUNCH = D("2025-03-03"), D("2024-06-03"), D("2024-09-02")
JUNO_LAUNCH, JUNO_FEEDBACK, JUNO_V2 = D("2025-06-16"), D("2025-09-01"), D("2026-03-10")
WEB_LAUNCH, CB_UTC_FIX = D("2025-10-01"), D("2025-09-15")
PW_OUT_A, PW_OUT_B, PW_BACKFILL = D("2026-02-10"), D("2026-02-13"), D("2026-02-16")
PW_V3, PW_V3_FIX = D("2026-05-04"), D("2026-05-21")
REF_RULE_CHANGE = D("2026-08-05")

def ids(prefix, n, width=12):
    out = set()
    while len(out) < n:
        out.update(rng.integers(0, 16 ** width, n - len(out) + 100).tolist())
    arr = np.array(list(out)[:n]); rng.shuffle(arr)
    return np.array([f"{prefix}_{x:0{width}x}" for x in arr])

HOUR_W = np.array([1, .6, .4, .3, .3, .4, .8, 1.5, 2.2, 2.6, 2.8, 3, 3.2, 3, 2.8, 2.8, 3, 3.3, 3.8, 4.4, 4.8, 4.4, 3.2, 2]); HOUR_W /= HOUR_W.sum()
def local_to_utc(day_idx, country):
    n = len(day_idx)
    local = DAYS[day_idx] + pd.to_timedelta(rng.choice(24, n, p=HOUR_W), unit="h") + pd.to_timedelta(rng.integers(0, 3600, n), unit="s")
    off = np.vectorize(TZ.get)(country) if n else np.array([])
    return local - pd.to_timedelta(off, unit="h")

# ------------------------------------------------------------------ saisonnalité
def seasonality(c):
    s = np.ones(ND); s *= np.where(DAYS.dayofweek >= 5, 1.1, 1.0)
    def mult(a, b, m):
        for d in pd.date_range(a, b):
            i = di(d)
            if 0 <= i < ND: s[i] *= m
    for y in (2024, 2025, 2026):
        nov = pd.date_range(f"{y}-11-01", f"{y}-11-30"); bf = nov[nov.dayofweek == 3][3] + pd.Timedelta(days=1)
        for k, m in [(-7, 1.3), (-4, 1.4), (-2, 1.6), (-1, 1.8), (0, 3.1), (1, 2.2), (2, 2.0), (3, 2.6), (4, 1.4)]:
            mult(bf + pd.Timedelta(days=k), bf + pd.Timedelta(days=k), m)
        mult(f"{y}-12-01", f"{y}-12-21", 1.4); mult(f"{y}-12-24", f"{y}-12-31", 0.8)
        if c == "FR":
            mult(f"{y}-01-08", f"{y}-02-04", 1.3); mult(f"{y}-06-25", f"{y}-07-22", 1.25); mult(f"{y}-08-01", f"{y}-08-20", 0.85)
        else:
            mult(f"{y}-07-08", f"{y}-07-11", 1.8); mult(f"{y}-08-05", f"{y}-08-25", 1.15)
    return s
SEAS = {"FR": seasonality("FR"), "US": seasonality("US")}

# ------------------------------------------------------------------ réseaux d'affiliation
networks = pd.DataFrame([
    dict(network_id="NET01", network_name="AffiliNet", reporting_currency="EUR", headquarters="FR"),
    dict(network_id="NET02", network_name="PartnerWave", reporting_currency="EUR", headquarters="FR"),
    dict(network_id="NET03", network_name="DirectLink", reporting_currency="ORDER", headquarters="UK"),
    dict(network_id="NET04", network_name="ClickBridge", reporting_currency="USD", headquarters="US"),
])

# ------------------------------------------------------------------ marchands (SCD2)
CATS = {  # commission, panier moyen (devise locale), sigma, p_annul, délai validation (j)
    "fashion": ((.06, .10), 75, .55, .17, (30, 75)), "electronics": ((.02, .045), 250, .75, .08, (30, 60)),
    "travel": ((.04, .08), 410, .7, .11, (45, 150)), "beauty": ((.07, .12), 48, .5, .05, (30, 60)),
    "home": ((.04, .08), 120, .7, .09, (30, 70)), "groceries": ((.01, .03), 85, .4, .03, (20, 45)),
    "marketplace": ((.02, .05), 55, .8, .10, (30, 70)), "sports": ((.05, .09), 90, .6, .11, (30, 70)),
    "food_delivery": ((.03, .06), 32, .35, .03, (15, 35)), "entertainment": ((.05, .10), 38, .6, .05, (20, 45)),
    "gift_cards": ((.01, .025), 50, .4, .02, (15, 30))}
counts = {"fashion": 24, "electronics": 11, "travel": 11, "beauty": 13, "home": 13, "groceries": 6,
          "marketplace": 5, "sports": 10, "food_delivery": 5, "entertainment": 9, "gift_cards": 4}
pre = ["Nova", "Brume", "Kado", "Volt", "Lumi", "Atelier", "Hublo", "Mira", "Zeph", "Orka", "Pixa", "Sola", "Ferro", "Tilda",
       "Quarto", "Vela", "Rivo", "Nimbo", "Corail", "Alto", "Bento", "Cobalt", "Dune", "Ember", "Fable", "Grove", "Halo",
       "Indigo", "Jasper", "Kiwi", "Loft", "Maple", "Nectar", "Opal", "Prism", "Quill", "Sable", "Tundra"]
suf = {"fashion": ["Mode", "Wear", "Closet", "Studio"], "electronics": ["Tech", "Digital", "Store", "Labs"],
       "travel": ["Voyages", "Trips", "Stay", "Air"], "beauty": ["Beauté", "Skin", "Glow", "Cosmetics"],
       "home": ["Maison", "Home", "Living", "Déco"], "groceries": ["Market", "Fresh", "Drive", "Épicerie"],
       "marketplace": ["Market", "Shop", "Bazaar"], "sports": ["Sport", "Outdoor", "Run", "Active"],
       "food_delivery": ["Eats", "Food", "Delivery"], "entertainment": ["Play", "Stream", "Tickets", "Games"],
       "gift_cards": ["Express", "Gift", "Cards"]}
rows, used, k = [], set(), 1
for cat, n in counts.items():
    for _ in range(n):
        while True:
            nm = f"{rng.choice(pre)} {rng.choice(suf[cat])}"
            if nm not in used: used.add(nm); break
        avail = rng.choice(["FR", "US", "FR,US"], p=[.45, .22, .33])
        net = {"FR": rng.choice(["NET01", "NET02", "NET03", "NET04"], p=[.35, .3, .25, .1]),
               "US": rng.choice(["NET04", "NET03"], p=[.6, .4]),
               "FR,US": rng.choice(["NET03", "NET04"], p=[.5, .5])}[avail]
        comm = round(rng.uniform(*CATS[cat][0]), 4)
        rows.append(dict(merchant_id=f"mer_{k:04d}", merchant_name=nm, category=cat, countries=avail, network_id=net,
                         commission_rate=comm, user_cashback_rate=round(comm * rng.uniform(.5, .7), 4),
                         card_linked_eligible=bool(avail != "US" and cat in ("groceries", "fashion", "sports", "home", "beauty") and rng.random() < .5),
                         partner_since=(START - pd.Timedelta(days=int(rng.integers(30, 900)))).normalize()))
        k += 1
M = pd.DataFrame(rows)
# merchants used by stories
i_hub = M.index[M.category == "marketplace"][0]
M.loc[i_hub, ["merchant_name", "countries", "network_id", "commission_rate", "user_cashback_rate"]] = ["Hublo Market", "FR,US", "NET03", .04, .025]
i_vol = M.index[(M.category == "electronics")][0]
M.loc[i_vol, ["merchant_name", "countries", "network_id", "commission_rate", "user_cashback_rate"]] = ["Voltik Digital", "FR", "NET01", .035, .02]
i_kado = M.index[M.category == "gift_cards"][0]
M.loc[i_kado, ["merchant_name", "countries", "network_id"]] = ["Kado Express", "FR", "NET02"]
i_brume = M.index[M.category == "fashion"][1]
M.loc[i_brume, ["merchant_name", "countries"]] = ["Brume Studio", "FR"]
pw_fr = M.index[(M.network_id == "NET02") & (M.countries == "FR") & ~M.index.isin([i_kado])][:2]
pop = 1 / np.arange(1, len(M) + 1) ** .9; rng.shuffle(pop)
pop[i_hub] = pop.max() * 2.2; pop[i_vol] = pop.max() * .6; pop[i_kado] = np.median(pop)
pop = np.where(M.network_id.values == "NET02", pop * 3, pop)
M["_pop"] = pop

scd = []
for r in M.itertuples():
    base = dict(merchant_id=r.merchant_id, merchant_name=r.merchant_name, category=r.category, countries=r.countries,
                network_id=r.network_id, commission_rate=r.commission_rate, user_cashback_rate=r.user_cashback_rate,
                card_linked_eligible=r.card_linked_eligible, valid_from=r.partner_since, valid_to=pd.NaT)
    if r.Index == i_hub:
        scd += [dict(base, valid_to=D("2026-01-01")), dict(base, commission_rate=.025, user_cashback_rate=.015, valid_from=D("2026-01-01"))]
    elif r.Index == i_brume:
        scd += [dict(base, valid_to=D("2025-04-14")), dict(base, merchant_name="Brume", valid_from=D("2025-04-14"))]
    elif r.Index in pw_fr:
        scd += [dict(base, valid_to=D("2025-07-01")), dict(base, network_id="NET03", valid_from=D("2025-07-01"),
                commission_rate=round(r.commission_rate * 1.1, 4))]
    else:
        scd.append(base)
dim_merchants = pd.DataFrame(scd)
dim_merchants["is_current"] = dim_merchants.valid_to.isna()
dim_merchants.insert(0, "merchant_sk", np.arange(1, len(dim_merchants) + 1))

# offres boostées
offers = []
for j, m_ in enumerate(rng.choice(M.merchant_id[~M.index.isin([i_hub, i_kado])], 14, replace=False)):
    a = START + pd.Timedelta(days=int(rng.integers(60, ND - 30)))
    r = M.set_index("merchant_id").loc[m_]
    offers.append(dict(offer_id=f"off_{j+1:03d}", merchant_id=m_, starts_at=a, ends_at=a + pd.Timedelta(days=14),
                       boosted_cashback_rate=round(r.commission_rate * rng.uniform(.85, 1.0), 4),
                       offer_label=f"Cashback x{rng.choice([1.5, 2])} sur {r.merchant_name}"))
dim_offers = pd.DataFrame(offers)

# ------------------------------------------------------------------ utilisateurs
N = 60000
growth = np.exp(np.linspace(0, 1.25, ND))
w_fr = growth * SEAS["FR"] ** .6
w_us = np.where(DAYS >= US_LAUNCH, np.clip((DAYS - US_LAUNCH).days / 300, .15, 1) * growth * .9, 0) * SEAS["US"] ** .6
p = np.concatenate([w_fr, w_us]); p /= p.sum()
pk = np.sort(rng.choice(2 * ND, N, p=p) % (2 * ND))
country = np.where(pk >= ND, "US", "FR"); sday = pk % ND
o = np.argsort(sday, kind="stable"); country, sday = country[o], sday[o]
created = local_to_utc(sday, country)
created = pd.DatetimeIndex(np.maximum(created.values, np.datetime64(START + pd.Timedelta(hours=7)))).astype("datetime64[ns]")

CH = ["organic", "referral", "paid_social", "paid_search", "influencer", "apple_search_ads"]
chp = {"FR": [.30, .22, .20, .10, .10, .08], "US": [.18, .12, .35, .15, .12, .08]}
channel = np.array([rng.choice(CH, p=chp[c]) for c in country])
platform = np.where(country == "FR", rng.choice(["ios", "android"], N, p=[.52, .48]), rng.choice(["ios", "android"], N, p=[.66, .34]))
web = (DAYS[sday] >= WEB_LAUNCH) & (rng.random(N) < .08)
platform = np.where(web, "web", platform)
channel = np.where((channel == "apple_search_ads") & (platform != "ios"), "paid_search", channel)
camp = {("paid_social", "FR"): ["meta_fr_prospecting", "meta_fr_retargeting", "tiktok_fr_always_on"],
        ("paid_social", "US"): ["meta_us_prospecting", "meta_us_retargeting", "tiktok_us_always_on"],
        ("paid_search", "FR"): ["google_fr_brand", "google_fr_generic"], ("paid_search", "US"): ["google_us_brand", "google_us_generic"],
        ("apple_search_ads", "FR"): ["asa_fr"], ("apple_search_ads", "US"): ["asa_us"]}
campaign = np.array([rng.choice(camp[(ch, c)]) if (ch, c) in camp else None for ch, c in zip(channel, country)], dtype=object)
age = rng.choice([20, 29, 39, 49, 60], N, p=[.18, .34, .24, .14, .10]) + rng.integers(-3, 5, N)
birth_year = np.where(rng.random(N) < .07, np.nan, DAYS[sday].year - age)
gender = rng.choice(["female", "male", "non_binary", None], N, p=[.53, .39, .01, .07])
email_dom = np.where(country == "FR", rng.choice(["gmail.com", "hotmail.fr", "yahoo.fr", "outlook.fr", "icloud.com", "orange.fr", "free.fr"], N, p=[.45, .14, .07, .08, .12, .08, .06]),
                     rng.choice(["gmail.com", "yahoo.com", "outlook.com", "icloud.com", "aol.com"], N, p=[.5, .12, .12, .22, .04]))

ext_p = np.where(country == "FR", .36, .26) * np.where(age >= 55, .6, 1.0) * np.where(platform == "web", 1.8, 1.0)
has_ext = rng.random(N) < np.clip(ext_p, 0, .9)
ext_lag = rng.exponential(12, N).astype(int)
bank_day = np.where((country == "FR") & (rng.random(N) < .18), np.maximum(sday, di(BANK_LAUNCH)) + rng.exponential(30, N).astype(int), 10 ** 9)

life_mean = pd.Series(channel).map({"organic": 190, "referral": 230, "paid_social": 85, "paid_search": 140, "influencer": 75, "apple_search_ads": 150}).values.astype(float)
life_mean *= np.where(has_ext, 1.7, 1) * np.where(bank_day < 10 ** 9, 1.3, 1) * np.where(country == "US", .85, 1)
dormant = rng.random(N) < np.where(np.isin(channel, ["paid_social", "influencer"]), .45, .30)
lifetime = np.where(dormant, rng.exponential(4, N), rng.exponential(life_mean)).astype(int) + 1
prop = rng.lognormal(0, .6, N)

uid = ids("usr", N + 200)
user_id, spare_ids = uid[:N], list(uid[N:])
referrer = np.full(N, None, dtype=object)
for i in np.where(channel == "referral")[0]:
    c = np.where((sday < sday[i] - 1) & (country == country[i]))[0]
    if len(c): referrer[i] = user_id[rng.choice(c[-4000:])]
channel = np.where((channel == "referral") & (referrer == None), "organic", channel)

# A/B onboarding (app uniquement)
ab = (DAYS[sday] >= D("2026-04-01")) & (DAYS[sday] < D("2026-05-13")) & (platform != "web")
variant = np.where(ab, np.where(rng.random(N) < .5, "control", "treatment"), None)
treat = variant == "treatment"

end_day = np.minimum(sday + lifetime, ND - 1)

# comptes internes (employés + QA) — correctement flaggés
NI = 45
i_sday = np.sort(rng.integers(0, ND - 30, NI))
i_country = np.where((DAYS[i_sday] >= US_LAUNCH) & (rng.random(NI) < .3), "US", "FR")
internal = dict(user_id=np.array([spare_ids.pop() for _ in range(NI)]), sday=i_sday, country=i_country,
                kind=rng.choice(["employee", "qa"], NI, p=[.7, .3]))
internal["created"] = local_to_utc(internal["sday"], internal["country"]).astype("datetime64[ns]")
CREATED = dict(zip(user_id, created)); CREATED.update(zip(internal["user_id"], internal["created"]))
ext_ts = created + pd.to_timedelta(ext_lag, unit="D") + pd.to_timedelta(rng.integers(0, 40000, N), unit="s")
EXT = {u_: t_ for u_, t_, h_ in zip(user_id, ext_ts, has_ext) if h_}
EXT.update({u_: t_ + pd.Timedelta(days=1) for u_, t_ in zip(internal["user_id"], internal["created"])})

# ------------------------------------------------------------------ helpers merchants
M_c = {c: M[M.countries.str.contains(c)].reset_index(drop=True) for c in ("FR", "US")}
fav = rng.choice(list(CATS), N, p=np.array([counts[c] for c in CATS]) / sum(counts.values()))
_cache = {}
def mprob(c, fc, card=False, cat=None):
    key = (c, fc, card, cat)
    if key not in _cache:
        m = M_c[c]; w_ = m._pop.values * np.where(m.category.values == fc, 3, 1)
        if card: w_ = w_ * m.card_linked_eligible.values
        if cat is not None:
            w2 = w_ * (m.category.values == cat); w_ = w2 if w2.sum() > 0 else w_
        w_ = np.where(m.merchant_id.values == M.merchant_id[i_kado], w_ * .3, w_)
        _cache[key] = (m.merchant_id.values, w_ / w_.sum())
    return _cache[key]
def pick(c, fc, n, **kw):
    ids_, pp = mprob(c, fc, **kw); return ids_[rng.choice(len(ids_), n, p=pp)]

# ------------------------------------------------------------------ Juno
INTENTS = ["product_search", "price_comparison", "gift_idea", "deal_hunting", "order_help", "cashback_question"]
INT_P = [.32, .22, .12, .18, .08, .08]
SHOP = {"product_search": .19, "price_comparison": .23, "gift_idea": .16, "deal_hunting": .21}
jl = di(JUNO_LAUNCH)
J = []
def juno_for(i_user, uidx, c, a, b, adopt_bonus, plat):
    if b <= a: return
    ramp = min(1, .3 + (a - jl) / 365)
    if rng.random() > .38 * ramp + adopt_bonus: return
    n = rng.poisson(.06 * prop[uidx] * (b - a + 1)) if uidx is not None else rng.poisson(.1 * (b - a + 1))
    if n == 0: return
    dd = rng.integers(a, b + 1, n)
    ts = local_to_utc(dd, np.full(n, c))
    for d, t_ in zip(dd, ts):
        it = INTENTS[rng.choice(6, p=INT_P)]
        v2 = DAYS[d] >= JUNO_V2
        model = "juno-2.0" if v2 else ("juno-1.1" if DAYS[d] >= D("2025-10-20") else "juno-1.0")
        shop = it in SHOP
        nprod = int(rng.integers(1, 9)) if shop else 0
        clicks = int(rng.random() < (.47 if v2 else .39)) * (1 + rng.poisson(.4)) if shop else 0
        fb = None
        if DAYS[d] >= JUNO_FEEDBACK:
            fb = rng.choice(["thumbs_up", "thumbs_down", None], p=([.40, .07, .53] if v2 else [.34, .11, .55]))
        J.append((i_user, t_, plat if plat != "web" or DAYS[d] >= WEB_LAUNCH else "ios", model, it,
                  max(1, rng.poisson(3 if it != "gift_idea" else 5)), nprod, clicks, fb, d, c, v2))

for i in range(N):
    juno_for(user_id[i], i, country[i], max(sday[i], jl), end_day[i], .10 if treat[i] else 0, platform[i])
for k_ in range(NI):
    juno_for(internal["user_id"][k_], None, internal["country"][k_], max(internal["sday"][k_], jl), ND - 1, .6, "ios")
juno = pd.DataFrame(J, columns=["user_id", "started_at", "platform", "model_version", "intent", "n_user_messages",
                                "n_products_shown", "n_merchant_clicks", "user_feedback", "xd", "xc", "xv2"])
juno["started_at"] = np.maximum(juno.started_at.astype("datetime64[ns]"), juno.user_id.map(CREATED) + pd.Timedelta(minutes=2))
juno.insert(0, "conversation_id", ids("cnv", len(juno)))

# ------------------------------------------------------------------ alertes prix
A = []
pal = di(ALERT_LAUNCH)
for i in np.where(rng.random(N) < .22)[0]:
    a, b = max(sday[i], pal), end_day[i]
    if b <= a: continue
    n = rng.poisson(.015 * prop[i] * (b - a + 1))
    if n: A += [(user_id[i], d, country[i], i) for d in rng.integers(a, b + 1, n)]
alerts = pd.DataFrame(A, columns=["user_id", "xd", "xc", "xi"])
alerts.insert(0, "alert_id", ids("alt", len(alerts)))
alerts["created_at"] = np.maximum(local_to_utc(alerts.xd.values, alerts.xc.values).astype("datetime64[ns]"), alerts.user_id.map(CREATED) + pd.Timedelta(minutes=3))
alerts["product_category"] = rng.choice(["electronics", "fashion", "home", "sports", "beauty", "travel"], len(alerts), p=[.38, .2, .17, .1, .08, .07])
alerts["currency"] = np.where(alerts.xc == "US", "USD", "EUR")
alerts["price_at_creation"] = np.round(rng.lognormal(np.log(140), .8, len(alerts)), 2)
alerts["target_price"] = np.round(alerts.price_at_creation * rng.uniform(.7, .95, len(alerts)), 2)
trig = rng.random(len(alerts)) < .42
lag = pd.to_timedelta(np.minimum(rng.exponential(18, len(alerts)), 89.9), unit="D")
alerts["triggered_at"] = pd.to_datetime(np.where(trig, alerts.created_at + lag, pd.NaT)).floor("s")
deleted_by_user = ~trig & (rng.random(len(alerts)) < .25)
del_at = alerts.created_at + pd.to_timedelta(rng.uniform(1, 60, len(alerts)), unit="D")
alerts["closed_at"] = pd.to_datetime(np.where(trig, alerts.triggered_at, np.where(deleted_by_user, del_at, alerts.created_at + pd.Timedelta(days=90))))
alerts["status"] = np.where(trig, "triggered", np.where(deleted_by_user, "deleted_by_user", "expired"))
open_ = alerts.closed_at > EXTRACT
alerts.loc[open_, "status"] = "active"; alerts.loc[open_, ["closed_at", "triggered_at"]] = pd.NaT
alerts = alerts[alerts.created_at <= EXTRACT]

# ------------------------------------------------------------------ achats (vérité terrain)
P = []  # (user_idx or internal key, user_id, day, country, merchant_id, source, conv_id, alert_id)
for i in range(N):
    a, b, c = sday[i], end_day[i], country[i]
    lam = .022 * prop[i] * (1.9 if has_ext[i] else 1) * (1.25 if c == "US" else 1) * SEAS[c][a:b + 1]
    if treat[i]: lam[:30] *= 1.22
    n = rng.poisson(lam.sum())
    if n == 0: continue
    dd = rng.choice(np.arange(a, b + 1), n, p=lam / lam.sum())
    ext_d = sday[i] + ext_lag[i] if has_ext[i] else 10 ** 9
    srcs = []
    for d in dd:
        opts, w_ = ["app_webview"], [1.0]
        if d >= ext_d: opts.append("extension"); w_.append(1.6)
        if d >= bank_day[i]: opts.append("card_linked"); w_.append(.5)
        if platform[i] == "web" and DAYS[d] >= WEB_LAUNCH: opts.append("web"); w_.append(.6)
        w_ = np.array(w_); srcs.append(opts[rng.choice(len(opts), p=w_ / w_.sum())])
    srcs = np.array(srcs)
    mer = np.empty(n, dtype=object)
    cl = srcs == "card_linked"
    if (~cl).any(): mer[~cl] = pick(c, fav[i], (~cl).sum())
    if cl.any(): mer[cl] = pick(c, fav[i], cl.sum(), card=True)
    P += [(i, user_id[i], d, c, m_, s_, None, None) for d, m_, s_ in zip(dd, mer, srcs)]
# internes : employés = usage normal x2 ; QA = petits achats de vérification chez de nouveaux partenaires
for k_ in range(NI):
    a, c = internal["sday"][k_], internal["country"][k_]
    n = rng.poisson((.05 if internal["kind"][k_] == "employee" else .08) * (ND - a))
    dd = rng.integers(a, ND, n)
    mer = pick(c, "fashion", n)
    src = rng.choice(["app_webview", "extension"], n)
    P += [(("int", k_), internal["user_id"][k_], d, c, m_, s_, None, None) for d, m_, s_ in zip(dd, mer, src)]
# Juno -> achats
for r in juno[juno.n_merchant_clicks > 0].itertuples():
    p_ = SHOP[r.intent] / .39 * (1.3 if r.xv2 else 1.0)
    if rng.random() < p_:
        d = min(r.xd + int(rng.random() < .25), ND - 1)
        ui = np.where(user_id == r.user_id)[0]
        fc = fav[ui[0]] if len(ui) else "fashion"
        P.append((ui[0] if len(ui) else None, r.user_id, d, r.xc, pick(r.xc, fc, 1)[0], "juno", r.conversation_id, None))
# alertes -> achats
for r in alerts[alerts.status == "triggered"].itertuples():
    if rng.random() < .31:
        d = di(r.triggered_at.normalize()) + int(rng.exponential(1.5))
        if d < ND:
            P.append((r.xi, r.user_id, d, r.xc, pick(r.xc, fav[r.xi], 1, cat=r.product_category)[0], "price_alert", None, r.alert_id))

# fraude au parrainage (juillet 2026) — référents créés en juin, filleuls 14-20 juillet
fr_ref_n, fr_n = 3, 152
fr_refs = [spare_ids.pop() for _ in range(fr_ref_n)]
fr_ref_day = rng.integers(di("2026-06-02"), di("2026-06-20"), fr_ref_n)
fr_users = [spare_ids.pop() for _ in range(fr_n)]
fr_day = rng.integers(di("2026-07-14"), di("2026-07-21"), fr_n)
fr_ref_of = rng.choice(fr_refs, fr_n, p=[.5, .3, .2])
kado = M.merchant_id[i_kado]
fr_created = local_to_utc(fr_day, np.full(fr_n, "FR")).astype("datetime64[ns]"); fr_ref_created = local_to_utc(fr_ref_day, np.full(fr_ref_n, "FR")).astype("datetime64[ns]")
CREATED.update(zip(fr_users, fr_created)); CREATED.update(zip(fr_refs, fr_ref_created))
for u_, d in zip(fr_users, fr_day):
    P.append((("fraud", u_), u_, d + int(rng.integers(0, 2)), "FR", kado, "app_webview", None, None))
for u_, d in zip(fr_refs, fr_ref_day):
    for dd in rng.integers(d, d + 30, 2):
        P.append((("fraud", u_), u_, dd, "FR", pick("FR", "fashion", 1)[0], "app_webview", None, None))

pur = pd.DataFrame(P, columns=["_key", "user_id", "xd", "country", "merchant_id", "source", "juno_conversation_id", "price_alert_id"])
pur["xd"] = pur.xd.clip(upper=ND - 1)
pur = pur[pur.xd >= 0].reset_index(drop=True)
pur["_fraud"] = pur.user_id.isin(fr_users)
pur["_true_ts"] = local_to_utc(pur.xd.values, pur.country.values)
pur["_true_ts"] = pur["_true_ts"].astype("datetime64[ns]")
pur["_true_ts"] = np.maximum(pur._true_ts, pur.user_id.map(CREATED) + pd.to_timedelta(rng.integers(300, 7200, len(pur)), unit="s"))
_e = pur.source == "extension"
pur.loc[_e, "_true_ts"] = np.maximum(pur.loc[_e, "_true_ts"], pur.loc[_e, "user_id"].map(EXT) + pd.to_timedelta(rng.integers(120, 3600, _e.sum()), unit="s"))
# les achats juno / alertes doivent suivre l'événement d'origine
jt = juno.set_index("conversation_id").started_at
m_ = pur.juno_conversation_id.notna()
pur.loc[m_, "_true_ts"] = np.maximum(pur.loc[m_, "_true_ts"], (pur.loc[m_, "juno_conversation_id"].map(jt) + pd.Timedelta(minutes=4)).astype("datetime64[ns]")).dt.floor("s")
at = alerts.set_index("alert_id").triggered_at
m_ = pur.price_alert_id.notna()
pur.loc[m_, "_true_ts"] = np.maximum(pur.loc[m_, "_true_ts"], (pur.loc[m_, "price_alert_id"].map(at) + pd.Timedelta(minutes=10)).astype("datetime64[ns]")).dt.floor("s")

# Hublo : baisse de volume après la renégociation
hub = M.merchant_id[i_hub]
pur = pur[~((pur.merchant_id == hub) & (pur._true_ts >= D("2026-01-01")) & (rng.random(len(pur)) < .33))].reset_index(drop=True)

# rattacher le SCD (réseau, taux en vigueur)
pur = pur.sort_values("_true_ts").reset_index(drop=True)
sc = dim_merchants.sort_values("valid_from").assign(valid_from=lambda d: d.valid_from.astype("datetime64[ns]"))
pur = pd.merge_asof(pur, sc[["merchant_id", "valid_from", "merchant_sk", "network_id", "category", "commission_rate", "user_cashback_rate"]],
                    left_on="_true_ts", right_on="valid_from", by="merchant_id", direction="backward").drop(columns="valid_from")
# offres boostées
pur["cashback_rate_applied"] = pur.user_cashback_rate
pur["offer_id"] = None
for r in dim_offers.itertuples():
    mm = (pur.merchant_id == r.merchant_id) & (pur._true_ts >= r.starts_at) & (pur._true_ts < r.ends_at)
    pur.loc[mm, "cashback_rate_applied"] = r.boosted_cashback_rate; pur.loc[mm, "offer_id"] = r.offer_id
    # effet volume du boost : on duplique ~40 % des achats de la période (demande additionnelle)
    extra = pur[mm].sample(frac=.4, random_state=int(r.Index))
    extra = extra.assign(_true_ts=extra._true_ts + pd.to_timedelta(rng.integers(-36000, 36000, len(extra)), unit="s"))
    pur = pd.concat([pur, extra], ignore_index=True)
pur = pur.sort_values("_true_ts").reset_index(drop=True)

# montants
mu = pur.category.map({k: v[1] for k, v in CATS.items()}).values; sg = pur.category.map({k: v[2] for k, v in CATS.items()}).values
amt = rng.lognormal(np.log(mu) - sg ** 2 / 2, sg) * np.where(pur.country == "US", 1.15, 1) * np.where(pur.source == "card_linked", .6, 1)
qa = pur._key.map(lambda x: isinstance(x, tuple) and x[0] == "int" and internal["kind"][x[1]] == "qa")
amt = np.where(qa, rng.uniform(5, 15, len(pur)), amt)
amt = np.where(pur._fraud & (pur.merchant_id == kado), rng.choice([20, 25, 30], len(pur)), amt)
pur["order_amount"] = np.round(np.maximum(amt, 2.5), 2)
pur["order_currency"] = np.where(pur.country == "US", "USD", "EUR")

# FX (jours ouvrés BCE)
bd = pd.bdate_range(START - pd.Timedelta(days=10), END)
hol = [D(f"{y}-{md}") for y in (2023, 2024, 2025, 2026) for md in ("01-01", "05-01", "12-25", "12-26")] + [D("2024-03-29"), D("2024-04-01"), D("2025-04-18"), D("2025-04-21"), D("2026-04-03"), D("2026-04-06")]
bd = bd[~bd.isin(hol)]
fxv = np.clip(1.09 + np.cumsum(rng.normal(0, .0035, len(bd))), 1.03, 1.19)
fx = pd.DataFrame(dict(rate_date=bd.date, base_currency="EUR", quote_currency="USD", rate=np.round(fxv, 4), source="ECB"))
fx_ff = fx.assign(rate_date=pd.to_datetime(fx.rate_date)).set_index("rate_date").rate.reindex(pd.date_range(bd[0], END)).ffill()

# coupons extension
ext = (pur.source == "extension").values
pur["coupon_codes_tested"] = np.where(ext, rng.poisson(3.2, len(pur)), 0)
cp = ext & (pur.coupon_codes_tested > 0) & (rng.random(len(pur)) < .33)
pur["coupon_discount_amount"] = np.where(cp, np.round(pur.order_amount * rng.uniform(.05, .2, len(pur)), 2), 0.0)

commission_local = pur.order_amount * pur.commission_rate
pur["cashback_amount"] = np.round(pur.order_amount * pur.cashback_rate_applied, 2)
rate_day = pur._true_ts.dt.normalize().map(fx_ff).values
net_ccy = pur.network_id.map(networks.set_index("network_id").reporting_currency)
pur["commission_currency"] = np.where(net_ccy == "ORDER", pur.order_currency, net_ccy)
conv = np.where(pur.commission_currency == pur.order_currency, 1.0,
                np.where(pur.commission_currency == "USD", rate_day, 1 / rate_day))
pur["commission_amount"] = np.round(commission_local * conv, 2)

# ---- défaut réaliste : ClickBridge envoyait l'heure locale de New York sans fuseau avant la v2
pur["purchased_at"] = pur._true_ts
cbm = (pur.network_id == "NET04") & (pur._true_ts < CB_UTC_FIX)
pur.loc[cbm, "purchased_at"] = pur.loc[cbm, "_true_ts"] - pd.Timedelta(hours=5)

# ---- délai de remontée (postback) + incident PartnerWave
lag_h = rng.lognormal(np.log(2.5), 1.2, len(pur))
lag_h = np.where(pur.source == "card_linked", rng.uniform(20, 72, len(pur)), lag_h)
lag_h = np.where(pur.network_id == "NET01", lag_h * 3, lag_h)
pur["reported_at"] = pur._true_ts + pd.to_timedelta(np.minimum(lag_h, 24 * 12), unit="h")
out = (pur.network_id == "NET02") & (pur.reported_at >= PW_OUT_A) & (pur.reported_at < PW_OUT_B)
pur.loc[out, "reported_at"] = PW_BACKFILL + pd.to_timedelta(rng.integers(3600, 30000, out.sum()), unit="s")

# ---- achats jamais trackés -> réclamations SAV
lost = (rng.random(len(pur)) < .008) & ~pur.source.isin(["card_linked"]) & ~pur._fraud
pur["_lost"] = lost

# ---- statuts
cancel_p = pur.category.map({k: v[3] for k, v in CATS.items()}).values.copy()
vol = (pur.merchant_id == M.merchant_id[i_vol]) & (pur._true_ts >= D("2025-11-01"))
cancel_p[vol] = .26
cancel_p = np.where(qa, .9, cancel_p)   # achats QA remboursés
cancelled = rng.random(len(pur)) < cancel_p
lo = pur.category.map({k: v[4][0] for k, v in CATS.items()}).values; hi = pur.category.map({k: v[4][1] for k, v in CATS.items()}).values
decision = pur._true_ts + pd.to_timedelta(rng.integers(lo, hi + 1), unit="D") + pd.to_timedelta(rng.integers(0, 86400, len(pur)), unit="s")
pur["_decision"] = decision
reason_pool = rng.choice(["order_returned", "order_cancelled", "not_eligible", "duplicate_order"], len(pur), p=[.55, .3, .1, .05])
reason_pool = np.where(vol & (rng.random(len(pur)) < .6), "order_returned", reason_pool)
reason_pool = np.where(qa, "order_cancelled", reason_pool)
BAN = D("2026-07-29 14:00")
fraud_tx = pur._fraud.values
partial = ~cancelled & pur.category.isin(["fashion", "electronics", "home", "sports"]).values & (rng.random(len(pur)) < .035)
partial_f = rng.uniform(.3, .8, len(pur))
claw = ~cancelled & (rng.random(len(pur)) < .006)
claw_at = decision + pd.to_timedelta(rng.integers(20, 60, len(pur)), unit="D")

hist = []
status, upd, final_comm, final_cb = [], [], pur.commission_amount.values.copy(), pur.cashback_amount.values.copy()
pid = ids("pur", len(pur))
pur["purchase_id"] = pid
for k_ in range(len(pur)):
    rep = pur.reported_at.iat[k_]; ca, cb = pur.commission_amount.iat[k_], pur.cashback_amount.iat[k_]
    h = [(pid[k_], "pending", ca, cb, rep, "reported_by_network")]
    st, ut = "pending", rep
    if fraud_tx[k_]:
        if BAN > rep:
            h.append((pid[k_], "cancelled", 0.0, 0.0, BAN, "fraud")); st, ut = "cancelled", BAN; ca = cb = 0.0
    elif decision[k_] <= EXTRACT:
        if cancelled[k_]:
            h.append((pid[k_], "cancelled", 0.0, 0.0, decision[k_], reason_pool[k_])); st, ut = "cancelled", decision[k_]; ca = cb = 0.0
        else:
            if partial[k_]:
                ca, cb = round(ca * partial_f[k_], 2), round(cb * partial_f[k_], 2)
                h.append((pid[k_], "validated", ca, cb, decision[k_], "partial_return"))
            else:
                h.append((pid[k_], "validated", ca, cb, decision[k_], "confirmed_by_merchant"))
            st, ut = "validated", decision[k_]
            if claw[k_] and claw_at[k_] <= EXTRACT:
                h.append((pid[k_], "cancelled", 0.0, 0.0, claw_at[k_], "merchant_clawback")); st, ut = "cancelled", claw_at[k_]; ca = cb = 0.0
    hist.append(h); status.append(st); upd.append(ut); final_comm[k_], final_cb[k_] = ca, cb
pur["status"] = status; pur["status_updated_at"] = pd.to_datetime(upd)
pur["commission_amount_final"] = final_comm; pur["cashback_amount_final"] = final_cb
pur["_hist"] = hist

# ---- SAV : réclamations pour achats non trackés + incident PartnerWave
T = []
pur["_claim"] = False
for k_ in np.where(pur._lost)[0]:
    if rng.random() < .5:
        cr = pur._true_ts.iat[k_] + pd.Timedelta(days=float(rng.uniform(3, 25)))
        if cr > EXTRACT: continue
        acc = rng.random() < .62
        res_at = cr + pd.Timedelta(days=float(rng.uniform(5, 30)))
        if res_at > EXTRACT:
            T.append((pur.user_id.iat[k_], cr, "missing_cashback", None, "open", pd.NaT, None)); continue
        T.append((pur.user_id.iat[k_], cr, "missing_cashback", pur.merchant_id.iat[k_], "claim_accepted" if acc else "claim_rejected", res_at, None))
        if acc:
            pur.iat[k_, pur.columns.get_loc("_claim")] = True
            pur.iat[k_, pur.columns.get_loc("reported_at")] = res_at
outage_users = pur[out & ~pur._lost].user_id.unique()
for u_ in outage_users:
    if rng.random() < .35:
        cr = D("2026-02-11") + pd.Timedelta(hours=float(rng.uniform(0, 110)))
        T.append((u_, cr, "missing_cashback", None, "resolved_by_backfill", PW_BACKFILL + pd.Timedelta(hours=float(rng.uniform(4, 30))), None))
# keep only tracked or claimed purchases, and only what was known at extraction time
pur = pur[(~pur._lost) | pur._claim]
pur.loc[pur._claim, "source"] = "missing_claim"
pur = pur[pur.reported_at <= EXTRACT].reset_index(drop=True)
for k_ in np.where(pur._claim)[0]:   # réclamation acceptée : pending à l'acceptation, validé ensuite
    res_at = pur.reported_at.iat[k_]; p_ = pur.purchase_id.iat[k_]
    ca, cb = pur.commission_amount.iat[k_], pur.cashback_amount.iat[k_]
    h = [(p_, "pending", ca, cb, res_at, "missing_claim_accepted")]
    vd = max(pur._decision.iat[k_], res_at + pd.Timedelta(days=float(rng.uniform(7, 30))))
    if vd <= EXTRACT:
        h.append((p_, "validated", ca, cb, vd, "confirmed_by_merchant")); st, ut = "validated", vd
    else:
        st, ut = "pending", res_at
    for col, val in [("_hist", h), ("status", st), ("status_updated_at", ut), ("commission_amount_final", ca), ("cashback_amount_final", cb)]:
        pur.iat[k_, pur.columns.get_loc(col)] = val

# ---- défaut réaliste : doublons de postbacks PartnerWave après la migration API v3
pur["network_order_ref"] = None
pref = {"NET01": "AN", "NET02": "PW", "NET03": "DL", "NET04": "CB"}
_u = np.unique(rng.integers(10 ** 9, 10 ** 10 - 1, int(len(pur) * 1.05))); rng.shuffle(_u)
pur["network_order_ref"] = [f"{pref[n]}-{x:010d}" for n, x in zip(pur.network_id, _u[:len(pur)])]
dmask = (pur.network_id == "NET02") & (pur.reported_at >= PW_V3) & (pur.reported_at < PW_V3_FIX) & (rng.random(len(pur)) < .12)
dups = pur[dmask].copy()
dups["purchase_id"] = ids("pur", len(dups) + len(pur))[-len(dups):]
dups["reported_at"] = dups.reported_at + pd.to_timedelta(rng.integers(60, 1800, len(dups)), unit="s")
dups["_hist"] = [[(p_, s_, a_, b_, (t_ if i_ else r_), w_) for i_, (_, s_, a_, b_, t_, w_) in enumerate(h)] for p_, h, r_ in zip(dups.purchase_id, dups._hist, dups.reported_at)]
pur = pd.concat([pur, dups], ignore_index=True)

# ------------------------------------------------------------------ dim_users
users = pd.DataFrame(dict(user_id=user_id, created_at=created, country=country, signup_platform=platform,
                          acquisition_channel=channel, acquisition_campaign=campaign, referrer_user_id=referrer,
                          birth_year=birth_year, gender=gender, email_domain=email_dom))
users["extension_first_installed_at"] = users.user_id.map(EXT)
users["card_linked_at"] = pd.to_datetime(np.where(bank_day < ND, DAYS[np.minimum(bank_day, ND - 1)] + pd.to_timedelta(rng.integers(30000, 80000, N), unit="s"), pd.NaT))
users["is_internal"] = False
iu = pd.DataFrame(dict(user_id=internal["user_id"], created_at=internal["created"],
                       country=internal["country"], signup_platform=rng.choice(["ios", "android"], NI),
                       acquisition_channel="organic", acquisition_campaign=None, referrer_user_id=None,
                       birth_year=rng.integers(1985, 2001, NI).astype(float), gender=rng.choice(["female", "male"], NI),
                       email_domain="joko.com", extension_first_installed_at=pd.NaT, card_linked_at=pd.NaT, is_internal=True))
iu["extension_first_installed_at"] = iu.user_id.map(EXT)
fu = pd.DataFrame(dict(user_id=fr_users + fr_refs,
                       created_at=list(fr_created) + list(fr_ref_created),
                       country="FR", signup_platform="android", acquisition_channel=["referral"] * fr_n + ["organic"] * fr_ref_n,
                       acquisition_campaign=None, referrer_user_id=list(fr_ref_of) + [None] * fr_ref_n,
                       birth_year=rng.integers(1998, 2006, fr_n + fr_ref_n).astype(float), gender=rng.choice(["female", "male"], fr_n + fr_ref_n),
                       email_domain=rng.choice(["gmail.com", "proton.me", "yopmail.com"], fr_n + fr_ref_n, p=[.4, .3, .3]),
                       extension_first_installed_at=pd.NaT, card_linked_at=pd.NaT, is_internal=False))
users = pd.concat([users, iu, fu], ignore_index=True)
users["risk_status"] = "ok"; users["risk_status_updated_at"] = pd.NaT
users.loc[users.user_id.isin(fr_users + fr_refs), ["risk_status", "risk_status_updated_at"]] = ["banned", BAN]
rv = users.sample(90, random_state=5).index
users.loc[rv, "risk_status"] = "under_review"
users.loc[rv, "risk_status_updated_at"] = users.loc[rv, "created_at"] + pd.to_timedelta(rng.integers(5, 200, 90), unit="D")
users.loc[users.risk_status_updated_at > EXTRACT, ["risk_status", "risk_status_updated_at"]] = ["ok", pd.NaT]
# RGPD : suppressions de compte
last_day = pd.Series(np.r_[end_day, np.full(NI, ND - 1), np.full(fr_n + fr_ref_n, ND - 1)], index=users.index)
del_cand = (~users.is_internal) & (users.risk_status == "ok") & (last_day < ND - 60) & (rng.random(len(users)) < .035)
del_at = DAYS[last_day.clip(upper=ND - 1)] + pd.to_timedelta(rng.integers(30, 400, len(users)), unit="D")
del_ok = del_cand & (pd.Series(del_at, index=users.index) <= EXTRACT)
users["is_deleted"] = del_ok
users["deleted_at"] = pd.to_datetime(np.where(del_ok, del_at, pd.NaT))
users.loc[del_ok, ["birth_year", "gender", "email_domain"]] = [np.nan, None, None]
users = users.sort_values("created_at").reset_index(drop=True)
deleted = set(users.user_id[users.is_deleted])

# ------------------------------------------------------------------ parrainage
first_rep = pur.sort_values("reported_at").groupby("user_id").first()
first_val = pur[pur.status == "validated"].sort_values("status_updated_at").groupby("user_id").status_updated_at.first()
R = []
for r in users[users.referrer_user_id.notna()].itertuples():
    rew = 5.0
    if r.user_id in first_rep.index:
        rep_at = first_rep.loc[r.user_id, "reported_at"]
        if rep_at < REF_RULE_CHANGE:
            q_at = rep_at + pd.Timedelta(hours=1)
        else:
            q_at = first_val.get(r.user_id, pd.NaT)
    else:
        q_at = pd.NaT
    if pd.isna(q_at) or q_at > EXTRACT:
        st = "pending" if (EXTRACT - r.created_at).days < 90 else "not_qualified"; q_at = pd.NaT
    else:
        st = "granted"
    rev = pd.NaT
    if r.user_id in fr_users and st == "granted":
        st, rev = "revoked", BAN
    R.append((r.referrer_user_id, r.user_id, r.created_at, q_at, rew, "USD" if r.country == "US" else "EUR", st, rev))
refs = pd.DataFrame(R, columns=["referrer_user_id", "referee_user_id", "referee_created_at", "qualified_at", "reward_amount", "reward_currency", "reward_status", "revoked_at"])
refs.insert(0, "referral_id", ids("ref", len(refs)))

# ------------------------------------------------------------------ paiements (retraits)
ucur = dict(zip(users.user_id, np.where(users.country == "US", "USD", "EUR")))
ev = pd.concat([
    pur[pur.status == "validated"][["user_id", "status_updated_at", "cashback_amount_final"]].set_axis(["user_id", "ts", "amt"], axis=1),
    refs[refs.reward_status.isin(["granted", "revoked"])][["referrer_user_id", "qualified_at", "reward_amount"]].set_axis(["user_id", "ts", "amt"], axis=1)])
ev = ev.sort_values("ts")
fast = set(fr_refs)
W = []
for u_, g in ev.groupby("user_id", sort=False):
    bal = 0.0
    for ts, a in zip(g.ts, g.amt):
        bal += a
        if bal >= 10 and (u_ in fast or rng.random() < .45):
            req = ts + pd.Timedelta(hours=float(rng.uniform(1, 6) if u_ in fast else rng.exponential(240)))
            if req > EXTRACT: continue
            cur = ucur.get(u_, "EUR")
            meth = rng.choice(["bank_transfer", "paypal", "gift_card"], p=[.55, .25, .2] if cur == "EUR" else [.35, .45, .2])
            fail = meth == "bank_transfer" and rng.random() < .02
            paid = req + pd.Timedelta(hours=float({"bank_transfer": rng.uniform(24, 96), "paypal": rng.uniform(1, 24), "gift_card": rng.uniform(0, 1)}[meth]))
            if fail:
                W.append((u_, req, round(bal, 2), cur, meth, "failed", pd.NaT, rng.choice(["invalid_iban", "account_closed"])))
                req = req + pd.Timedelta(days=float(rng.uniform(2, 10))); paid = req + pd.Timedelta(days=2)
                if req > EXTRACT: continue
            W.append((u_, req, round(bal, 2), cur, meth, "paid" if paid <= EXTRACT else "processing", paid if paid <= EXTRACT else pd.NaT, None))
            bal = 0.0
payouts = pd.DataFrame(W, columns=["user_id", "requested_at", "amount", "currency", "method", "status", "paid_at", "failure_reason"])
payouts["gift_card_bonus_amount"] = np.where(payouts.method == "gift_card", np.round(payouts.amount * .1, 2), 0.0)
payouts = payouts.sort_values("requested_at").reset_index(drop=True)
payouts.insert(0, "payout_id", ids("pay", len(payouts)))
for r in payouts[payouts.status == "failed"].itertuples():
    T.append((r.user_id, r.requested_at + pd.Timedelta(hours=float(rng.uniform(2, 48))), "payout_issue", None, "info_provided", r.requested_at + pd.Timedelta(days=2), None))

# ------------------------------------------------------------------ sessions
S_u, S_d = [], []
for i in range(N):
    a, b = sday[i], end_day[i]
    n = rng.poisson(.15 * prop[i] ** .7 * (b - a + 1)) + 1
    dd = np.sort(rng.integers(a, b + 1, n)); dd[0] = a
    S_u.append(np.full(n, i)); S_d.append(dd)
si, sd = np.concatenate(S_u), np.concatenate(S_d)
sess = pd.DataFrame(dict(user_id=user_id[si], xd=sd, country=country[si], platform=platform[si]))
for k_ in range(NI):
    n = rng.poisson(.4 * (ND - internal["sday"][k_]))
    sess = pd.concat([sess, pd.DataFrame(dict(user_id=internal["user_id"][k_], xd=rng.integers(internal["sday"][k_], ND, n), country=internal["country"][k_], platform="ios"))])
for u_, d in zip(fr_users + fr_refs, list(fr_day) + list(fr_ref_day)):
    sess = pd.concat([sess, pd.DataFrame(dict(user_id=[u_] * 2, xd=[d, min(d + 1, ND - 1)], country="FR", platform="android"))])
sess = sess.reset_index(drop=True)
sess["started_at"] = local_to_utc(sess.xd.values, sess.country.values)
cr_map = users.set_index("user_id").created_at
first = ~sess.duplicated("user_id")
sess.loc[first, "started_at"] = sess.loc[first, "user_id"].map(cr_map) + pd.Timedelta(seconds=20)
sess["started_at"] = np.maximum(sess.started_at, sess.user_id.map(cr_map))
# web users sometimes on mobile and vice versa
sess.loc[(sess.platform == "web") & (rng.random(len(sess)) < .3), "platform"] = "ios"
mob_web = (sess.platform != "web") & (sess.started_at >= WEB_LAUNCH) & (rng.random(len(sess)) < .04)
sess.loc[mob_web, "platform"] = "web"
# versions d'app : une release toutes les ~6 semaines, adoption progressive
rel = pd.date_range("2023-11-06", END, freq="42D")
vers = [f"{4 + (i_ // 6)}.{i_ % 6}.0" for i_ in range(len(rel))]
v_idx = np.searchsorted(rel.values, sess.started_at.values, side="right") - 1 - np.minimum(rng.geometric(.45, len(sess)) - 1, 4)
v_idx = np.clip(v_idx, 0, len(rel) - 1)
sess["app_version"] = np.where(sess.platform == "web", None, np.array(vers)[v_idx])
vnum = np.array([int(v.split(".")[0]) * 10 + int(v.split(".")[1]) for v in vers])[v_idx]
sess["duration_sec"] = np.round(rng.lognormal(np.log(95), .9, len(sess))).astype(float)
sess.loc[sess.platform == "web", "duration_sec"] = np.round(sess.loc[sess.platform == "web", "duration_sec"] * 2.2)
sess.loc[(sess.platform == "android") & (vnum < 42), "duration_sec"] = np.nan   # SDK Android < 4.2 n'envoie pas la durée
sess["screens_viewed"] = rng.poisson(5, len(sess)) + 1
sess["opened_juno"] = (sess.started_at >= JUNO_LAUNCH) & (rng.random(len(sess)) < .12)
sess = sess[(sess.started_at <= EXTRACT) & ~sess.user_id.isin(deleted)].sort_values("started_at").reset_index(drop=True)
sess.insert(0, "session_id", ids("ses", len(sess), 14))

# ------------------------------------------------------------------ SAV : autres tickets
act = users[~users.is_deleted].sample(2600, random_state=9)
for r in act.itertuples():
    cr = r.created_at + pd.Timedelta(days=float(rng.uniform(1, 300)))
    if cr > EXTRACT: continue
    topic = rng.choice(["account_access", "how_it_works", "juno_feedback", "other"], p=[.35, .35, .1, .2])
    if topic == "juno_feedback" and cr < JUNO_LAUNCH: topic = "how_it_works"
    res = cr + pd.Timedelta(hours=float(rng.exponential(30)))
    T.append((r.user_id, cr, topic, None, "info_provided", res if res <= EXTRACT else pd.NaT, None))
tickets = pd.DataFrame(T, columns=["user_id", "created_at", "topic", "merchant_id", "resolution", "resolved_at", "csat"])
tickets.loc[tickets.resolved_at.isna(), "resolution"] = None
tickets["csat_score"] = np.where(tickets.resolved_at.notna() & (rng.random(len(tickets)) < .35),
                                 np.where(tickets.resolution.isin(["claim_rejected"]), rng.choice([1, 2, 3], len(tickets)), rng.choice([3, 4, 5], len(tickets), p=[.15, .35, .5])), np.nan)
tickets = tickets.drop(columns="csat").sort_values("created_at").reset_index(drop=True)
tickets.insert(0, "ticket_id", ids("tkt", len(tickets)))
tickets.loc[tickets.user_id.isin(deleted), "user_id"] = None   # pseudonymisé après suppression

# ------------------------------------------------------------------ marketing
u_paid = users[users.acquisition_channel.isin(["paid_social", "paid_search", "apple_search_ads"]) & ~users.is_internal]
cnt = u_paid.assign(date=u_paid.created_at.dt.normalize()).groupby(["date", "country", "acquisition_campaign", "acquisition_channel"]).size().rename("n").reset_index()
camps = pd.DataFrame([(c_, ch, co) for (ch, co), cs in camp.items() for c_ in cs], columns=["acquisition_campaign", "acquisition_channel", "country"])
grid = pd.merge(pd.DataFrame(dict(date=DAYS)), camps, how="cross")
grid = grid[~((grid.country == "US") & (grid.date < US_LAUNCH))]
mk = grid.merge(cnt, how="left").fillna({"n": 0})
base_cac = mk.acquisition_campaign.map(lambda c_: 3.5 if "brand" in c_ else (6 if "asa" in c_ else (9 if "retarget" in c_ else (8 if "tiktok" in c_ else (12 if "generic" in c_ else 7.5)))))
cac = base_cac * np.where(mk.country == "US", 1.9, 1)
mk["spend"] = np.round(np.maximum(mk.n, rng.poisson(.4, len(mk))) * cac * rng.lognormal(0, .25, len(mk)), 2)
mk["impressions"] = (mk.spend * rng.uniform(80, 160, len(mk))).astype(int)
mk["clicks"] = (mk.impressions * rng.uniform(.008, .02, len(mk))).astype(int)
ios_share = .55
mk["installs_attributed"] = rng.binomial(mk.n.astype(int), np.where(mk.acquisition_channel == "apple_search_ads", .95, .72))
mk["platform_source"] = mk.acquisition_campaign.map(lambda c_: "meta_ads" if c_.startswith("meta") else ("tiktok_ads" if c_.startswith("tiktok") else ("google_ads" if c_.startswith("google") else "apple_search_ads")))
mk["currency"] = np.where(mk.country == "US", "USD", "EUR")
mk = mk.rename(columns={"acquisition_campaign": "campaign_name", "acquisition_channel": "channel"})[["date", "platform_source", "channel", "campaign_name", "country", "currency", "spend", "impressions", "clicks", "installs_attributed"]]
# influence : factures mensuelles
inf = users[users.acquisition_channel == "influencer"].assign(m=lambda d: d.created_at.dt.to_period("M")).groupby(["m", "country"]).size().rename("n").reset_index()
inv = pd.DataFrame(dict(date=inf.m.dt.to_timestamp(), platform_source="influence_invoices", channel="influencer",
                        campaign_name="influence_" + inf.country.str.lower() + "_" + inf.m.astype(str).str.replace("-", "_"),
                        country=inf.country, currency=np.where(inf.country == "US", "USD", "EUR"),
                        spend=np.round(inf.n * np.where(inf.country == "US", 11.5, 6.0) * rng.lognormal(0, .15, len(inf)), -1),
                        impressions=np.nan, clicks=np.nan, installs_attributed=np.nan))
marketing = pd.concat([mk, inv]).sort_values(["date", "platform_source", "campaign_name"]).reset_index(drop=True)
marketing["date"] = marketing.date.dt.date

# ------------------------------------------------------------------ expériences
experiments = pd.DataFrame([
    dict(experiment_id="exp_2025_10_cashback_display", name="Affichage du cashback en montant plutôt qu'en %",
         hypothesis="Afficher le cashback en € (ex. « 3,20 € ») plutôt qu'en % sur la page marchand augmente le taux d'achat après visite.",
         unit="user", population="Utilisateurs actifs FR+US, app mobile", primary_metric="purchase_within_7d_of_exposure",
         start_date="2025-10-06", end_date="2025-11-02", allocation="50/50", status="concluded", decision="not_shipped"),
    dict(experiment_id="exp_2026_04_juno_onboarding", name="Onboarding guidé par Juno",
         hypothesis="Un onboarding où Juno propose 3 bons plans personnalisés augmente la part de nouveaux inscrits qui font un 1er achat cashback dans les 30 jours.",
         unit="user", population="Nouveaux inscrits app mobile FR+US", primary_metric="first_purchase_within_30d",
         start_date="2026-04-01", end_date="2026-05-12", allocation="50/50", status="concluded", decision=None)])
ex1_pool = sess[(sess.started_at >= "2025-10-06") & (sess.started_at < "2025-11-03") & (sess.platform != "web")].drop_duplicates("user_id")
ex1_pool = ex1_pool.sample(frac=.5, random_state=11)
_pp = pur[["user_id", "purchased_at"]]
_m = _pp.merge(ex1_pool[["user_id", "started_at"]], on="user_id")
_buy = set(_m[(_m.purchased_at >= _m.started_at) & (_m.purchased_at < _m.started_at + pd.Timedelta(days=7))].user_id)
_y = ex1_pool.user_id.isin(_buy).values
_r2 = np.random.default_rng(2025)
while True:
    _v = _r2.choice(["control", "treatment"], len(ex1_pool))
    _a, _b = _y[_v == "control"], _y[_v == "treatment"]; _p0 = _y.mean()
    if abs((_b.mean() - _a.mean()) / np.sqrt(_p0 * (1 - _p0) * (1 / len(_a) + 1 / len(_b)))) < .6: break
ex1 = pd.DataFrame(dict(experiment_id="exp_2025_10_cashback_display", user_id=ex1_pool.user_id.values,
                        variant=_v, first_exposed_at=ex1_pool.started_at.values,
                        platform=ex1_pool.platform.values))
ex2u = users[users.user_id.isin(user_id[ab])]
ex2 = pd.DataFrame(dict(experiment_id="exp_2026_04_juno_onboarding", user_id=ex2u.user_id.values,
                        variant=ex2u.user_id.map(dict(zip(user_id, variant))).values,
                        first_exposed_at=ex2u.created_at.values + np.timedelta64(15, "s"), platform=ex2u.signup_platform.values))
exposures = pd.concat([ex1, ex2], ignore_index=True)
exposures = exposures[~exposures.user_id.isin(deleted)]

# ------------------------------------------------------------------ changelog
changelog = pd.DataFrame([
    ("2024-03-18", "release", "Extension v3 : test automatique des codes promo", "L'extension teste les codes promo connus au moment du paiement."),
    ("2024-06-03", "release", "Cashback en magasin par carte liée (FR)", "Les utilisateurs FR peuvent lier une carte bancaire pour gagner du cashback en magasin chez les marchands éligibles."),
    ("2024-09-02", "release", "Alertes prix", "Création d'alertes sur un produit avec un prix cible. Expiration automatique après 90 jours."),
    ("2025-01-20", "release", "App 4.2 : nouveau SDK analytics Android", "Les sessions Android remontent désormais leur durée. Les versions antérieures ne l'envoient pas."),
    ("2025-03-03", "launch", "Lancement aux États-Unis", "Ouverture de l'app aux US (iOS + Android), montants en USD."),
    ("2025-04-14", "partner", "Rebranding : Brume Studio devient Brume", "Même marchand, même identifiant, nouveau nom."),
    ("2025-06-16", "release", "Lancement de Juno (juno-1.0)", "Assistant shopping conversationnel disponible pour tous."),
    ("2025-07-01", "partner", "Migration de 2 marchands de PartnerWave vers DirectLink", "Nouveaux contrats négociés, commissions revues à la hausse."),
    ("2025-09-01", "release", "Juno : boutons de feedback", "Les utilisateurs peuvent noter une conversation (pouce haut/bas)."),
    ("2025-09-15", "data", "ClickBridge : intégration v2", "Nouvelle intégration des postbacks ClickBridge. Les horodatages reçus sont désormais normalisés en UTC."),
    ("2025-10-01", "release", "Lancement de l'app web (desktop)", "Nouvelle plateforme « web »."),
    ("2025-10-06", "experiment", "Démarrage exp_2025_10_cashback_display", "Voir la table dim_experiments."),
    ("2025-10-20", "release", "Juno 1.1", "Améliorations mineures, nouveau catalogue produits."),
    ("2026-01-01", "partner", "Renégociation Hublo Market", "Commission 4 % -> 2,5 %, cashback utilisateur 2,5 % -> 1,5 %."),
    ("2026-02-10", "incident", "Incident PartnerWave : postbacks interrompus", "Le réseau n'a envoyé aucune conversion du 10/02 au 12/02. Les conversions ont été rejouées le 16/02 (reported_at décalé, purchased_at correct)."),
    ("2026-03-10", "release", "Juno 2.0", "Nouveau modèle et meilleure recherche produit."),
    ("2026-04-01", "experiment", "Démarrage exp_2026_04_juno_onboarding", "Voir la table dim_experiments."),
    ("2026-05-04", "data", "PartnerWave : migration vers l'API v3", "Nouveau format de postback ; ingestion adaptée."),
    ("2026-05-21", "data", "PartnerWave : correctif d'ingestion", "Correctif déployé sur le connecteur PartnerWave (ticket DATA-412)."),
    ("2026-07-29", "incident", "Abus du programme de parrainage", "Vague de comptes créés pour toucher les primes. Comptes bannis, achats annulés, primes révoquées."),
    ("2026-08-05", "policy", "Parrainage : nouvelle règle de versement", "La prime est versée quand le 1er achat du filleul est validé, et non plus dès qu'il est signalé."),
], columns=["date", "type", "title", "description"])

# ------------------------------------------------------------------ tables finales
fct_purchases = pur.rename(columns={"commission_amount": "commission_amount_initial", "cashback_amount": "cashback_amount_initial"})
fct_purchases = fct_purchases.assign(commission_amount=fct_purchases.commission_amount_final, cashback_amount=fct_purchases.cashback_amount_final)
fct_purchases = fct_purchases[["purchase_id", "network_id", "network_order_ref", "merchant_id", "user_id", "source", "purchased_at", "reported_at",
    "order_amount", "order_currency", "commission_amount", "commission_currency", "cashback_amount", "cashback_rate_applied", "offer_id",
    "status", "status_updated_at", "coupon_codes_tested", "coupon_discount_amount", "juno_conversation_id", "price_alert_id"]].sort_values("reported_at")
fct_purchases["cashback_currency"] = fct_purchases.order_currency
hist_rows = [x for h in pur._hist for x in h]
fct_status = pd.DataFrame(hist_rows, columns=["purchase_id", "status", "commission_amount", "cashback_amount", "changed_at", "reason"])
fct_status = fct_status[fct_status.changed_at <= EXTRACT].sort_values(["changed_at"]).reset_index(drop=True)
fct_status.insert(0, "event_id", np.arange(1, len(fct_status) + 1))
juno_out = juno[(juno.started_at <= EXTRACT) & ~juno.user_id.isin(deleted)].drop(columns=["xd", "xc", "xv2"])
alerts_out = alerts[~alerts.user_id.isin(deleted)][["alert_id", "user_id", "created_at", "product_category", "currency", "price_at_creation", "target_price", "status", "triggered_at", "closed_at"]]
dim_merchants_out = dim_merchants.copy()

tables = {
    "dim_users": users, "dim_merchants": dim_merchants_out, "dim_affiliate_networks": networks,
    "dim_merchant_offers": dim_offers, "dim_experiments": experiments, "dim_fx_rates": fx,
    "fct_purchases": fct_purchases, "fct_purchase_status_history": fct_status, "fct_payouts": payouts,
    "fct_referrals": refs, "fct_app_sessions": sess[["session_id", "user_id", "started_at", "platform", "app_version", "duration_sec", "screens_viewed", "opened_juno"]],
    "fct_juno_conversations": juno_out, "fct_price_alerts": alerts_out, "fct_support_tickets": tickets,
    "fct_marketing_spend": marketing, "fct_experiment_exposures": exposures, "ref_changelog": changelog,
}
con = sqlite3.connect(f"{OUT}/joko_warehouse.sqlite")
for name, df in tables.items():
    df = df.copy()
    for c in df.columns:
        if df[c].dtype == float and not any(k in c for k in ("amount", "spend", "price", "rate")) and (df[c].dropna() % 1 == 0).all():
            df[c] = df[c].astype("Int64")   # entiers nullables (évite « 1990.0 »)
        if pd.api.types.is_datetime64_any_dtype(df[c]):
            df[c] = df[c].dt.strftime("%Y-%m-%d %H:%M:%S")
    df.to_csv(f"{OUT}/{name}.csv", index=False)
    df.to_sql(name, con, index=False, if_exists="replace")
    print(f"{name:32s} {len(df):>9,d}")
con.close()
