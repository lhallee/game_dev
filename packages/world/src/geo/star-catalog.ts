// Written by data/bake-stars.ts. Positions from the Hipparcos catalogue by way of d3-celestial
// (BSD-3-Clause, © 2015 Olaf Frohn). Six bytes per star, brightest first.
export const STARS =
  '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' +
  '5gpA178sFVXiBsBO'

/** Common name and Bayer letter with constellation, in the same order. */
export const STAR_NAMES =
  'Sirius/α CMa|Canopus/α Car|Arcturus/α Boo|Rigil Kentaurus/α1 Cen|Vega/α Lyr|Capella/α Aur|Rigel/β Ori|Procyon/α CMi|Ache' +
  'rnar/α Eri|Betelgeuse/α Ori|Hadar/β Cen|Altair/α Aql|Acrux/α1 Cru|Aldebaran/α Tau|Spica/α Vir|Antares/α Sco|Pollux/β Gem' +
  '|Fomalhaut/α PsA|Mimosa/β Cru|Deneb/α Cyg|Toliman/α2 Cen|Regulus/α Leo|Adhara/ε CMa|Castor/α Gem|Gacrux/γ Cru|Shaula/λ S' +
  'co|Bellatrix/γ Ori|Elnath/β Tau|Miaplacidus/β Car|Alnilam/ε Ori|Alnair/α Gru|Alnitak/ζ Ori|Regor/γ2 Vel|Alioth/ε UMa|Mir' +
  'fak/α Per|Kaus Australis/ε Sgr|Dubhe/α UMa|Wezen/δ CMa|Alkaid/η UMa|Avior/ε Car|Sargas/θ Sco|Menkalinan/β Aur|Atria/α Tr' +
  'A|Alhena/γ Gem|Alsephina/δ Vel|Peacock/α Pav|Polaris/α UMi|Mirzam/β CMa|Alphard/α Hya|Hamal/α Ari|Algieba/γ1 Leo|Diphda/' +
  'β Cet|Nunki/σ Sgr|Menkent/θ Cen|Alpheratz/α And|Mirach/β And|Saiph/κ Ori|Kochab/β UMi|Tiaki/β Gru|Rasalhague/α Oph|Algol' +
  '/β Per|Almach/γ1 And|Denebola/β Leo|Navi/γ Cas|Muhlifain/γ Cen|Naos/ζ Pup|Aspidiske/ι Car|Alphecca/α CrB|Suhail/λ Vel|Mi' +
  'zar/ζ UMa|Sadr/γ Cyg|Shedar/α Cas|Eltanin/γ Dra|Mintaka/δ Ori|Caph/β Cas|/ε Cen|Dschubba/δ Sco|Larawag/ε Sco|Men/α Lup|/' +
  'η Cen|Merak/β UMa|Izar/ε Boo|Enif/ε Peg|Mula/κ Sco|Ankaa/α Phe|Phecda/γ UMa|Sabik/η Oph|Scheat/β Peg|Aludra/η CMa|Aldera' +
  'min/α Cep|Markeb/κ Vel|Aljanah/ε Cyg|Markab/α Peg|Menkar/α Cet|Saik/ζ Oph|Alnair/ζ Cen|Zosma/δ Leo|Acrab/β1 Sco|Arneb/α ' +
  'Lep|/δ Cen|Gienah/γ Crv|Ascella/ζ Sgr|Zubeneschamali/β Lib|Unukalhai/α Ser|Sheratan/β Ari|Phact/α Col|Mahasim/θ Aur|Kraz' +
  '/β Crv|Ruchbah/δ Cas|Muphrid/η Boo|KeKouan/β Lup|Hassaleh/ι Aur|/μ Vel|/α Mus|Lesath/υ Sco|/π Pup|Kaus Media/δ Sgr|Taraz' +
  'ed/γ Aql|Yed Prior/δ Oph|Athebyne/η Dra|/θ Car|Porrima/γ Vir|Hatysa/ι Ori|/ι Cen|Zubenelgenubi/α2 Lib|Cebalrai/β Oph|Cur' +
  'sa/β Eri|Kornephoros/β Her|Rasalgethi/α1 Her|Imai/δ Cru|Rastaban/β Dra|/γ Lup|Nihal/β Lep|Rutilicus/ζ Her|/β Hyi|Paikauh' +
  'ale/τ Sco|Kaus Borealis/λ Sgr|Algenib/γ Peg|Tureis/ρ Pup|/β TrA|Atik/ζ Per|/β Ara|Choo/α Ara|Alcyone/η Tau|Vindemiatrix/' +
  'ε Vir|Deneb Algedi/δ Cap|/α Hyi|Fawaris/δ Cyg|Tejat/μ Gem|/γ TrA|/α Tuc|Acamar/θ1 Eri|Albaldah/π Sgr|Gomeisa/β CMi|Cor C' +
  'aroli/α2 CVn|Fang/π Sco|/ε Per|Alniyat/σ Sco|Sadalsuud/β Aqr|/γ Per|/υ Car|Matar/η Peg|/τ Pup|Algorab/δ Crv|Sadalmelik/α' +
  ' Aqr|Zaurak/γ Eri|Tianguan/ζ Tau|Algenubi/ε Leo|Alnasl/γ2 Sgr|/γ Hya|Girtab/ι1 Sco|Okab/ζ Aql|Mizan/β Tri|/ψ UMa|Pherkad' +
  '/γ UMi|Xamidimura/μ1 Sco|Aldhanab/γ Gru|/δ Per|Furud/ζ CMa|Al Zara/ο2 CMa|Minkar/ε Crv|Almaaz/ε Aur|/β Mus|Seginus/γ Boo' +
  '|Albireo/β1 Cyg|Dabih/β Cap|Mebsuta/ε Gem|Tania Australis/μ UMa|Altais/δ Dra|Hamalwarid/η Sgr|/ζ Hya|/ν Hya|/λ Cen|Persi' +
  'an/α Ind|Wazn/β Col|Talitha/ι UMa|/ζ Ara|Sarin/δ Her|Ke Kwan/κ Cen|/α Lyn|/N Vel|/π Her|/ν Pup|/θ UMa|Aldhibah/ζ Dra|Nam' +
  'alsadirah/φ Sgr|Haedus/η Aur|/α Cir|Tabit/π3 Ori|/ε Lep|/κ Oph|Fuyue/G Sco|/ζ Cyg|Errai/γ Cep|/δ Lup|Yed Posterior/ε Oph' +
  '|/η Ser|Alfirk/β Cep|/α Pic|/θ Aql|/σ Pup|/π Hya|Brachium/σ Lib|Sulafat/γ Lyr|/γ Hyi|/δ And|Garafsa/θ Oph|Skat/δ Aqr|/μ ' +
  'Lep|/ω Car|Edasich/ι Dra|/α Dor|/p Car|Propus/η Gem|/γ Ara|/β Phe|Gorgonea Tertia/ρ Per|Megrez/δ UMa|/η Sco|Sinistra/ν O' +
  'ph|/τ Sgr|/α Ret|Chertan/θ Leo|Azmidi/ξ Pup|Segin/ε Cas|Saif al Jabbar/η Ori|Alzirr/ξ Gem|Muscida/ο UMa|Almizan/δ Aql|/ε' +
  ' Lup|Ashlesha/ε Hya|Heze/ζ Vir|Meissa/λ Ori|/q Car|Minelauva/δ Vir|/ζ Cep|Chamukuy/θ2 Tau|/γ Phe|/λ Tau|/ν Cen|/ζ Lup|Ka' +
  'balfird/η Cep|Homam/ζ Peg|Mothallah/α Tri|/η Lup|/μ Her|/β Pav|/a Car|Adhafera/ζ Leo|Al Thalimain Prior/λ Aql|Tania Bore' +
  'alis/λ UMa|Achird/η Cas|Dheneb/η Cet|/χ Car|Thiba/δ Boo|Kaffaljidhma/γ Cet|/μ Cen|Al Jabhah/η Leo|/η Her|/τ Cet|Unurguni' +
  'te/σ CMa|Alula Borealis/ν UMa|Nekkar/β Boo|/α Tel|/ε Gru|/κ CMa|Wasat/δ Gem|/ι Cep|/γ Sge|Sadalbari/μ Peg|Rana/δ Eri|Sub' +
  'ra/ο Leo|/φ Vel|Sheliak/β Lyr|/ξ2 Sgr|Biham/θ Peg|Ain/ε Tau|Tarf/β Cnc|/ξ Hya|/μ Ser|/ξ Ser|Beemim/υ4 Eri|/ζ Lep|/ι Lup|' +
  'Alahakan/χ Dra|/δ Pav|Deneb Kaitos Shemali/ι Cet|/φ Eri|Labr/δ Crt|Pipirima/μ2 Sco|/κ Gem|Alkaphrah/κ UMa|/ρ Boo|/φ1 Lup' +
  '|/λ Gem|Algedi/α2 Cap|Nembus/And|/τ Ori|Kursi al Jabbar/γ Lep|Zavijava/β Vir|Ginan/ε Cru|Al Naymat/θ Cet|/θ Gem|/ο Vel|/' +
  'ψ Vel|/υ Lib|/δ Ara|Bharani/c Ari|/ο Tau|/λ Hya|/δ Mus|/η Pav|Alpherg/η Psc|Atlas/Tau|/c Pup|Grafias/ζ2 Sco|/ο And|/λ Mu' +
  's|Rotanev/β Del|Prima Hyadum/γ Tau|/h UMa|Nasak Shamiya/β Ser|/θ Ara|Sadaltager/ζ1 Aqr|Nusakan/β CrB|/τ Lib|Thuban/α Dra' +
  '|/β Ind|/π4 Ori|/α Pyx|/δ Sge|/c2 Aqr|Fulu/ζ Cas|/χ Eri|Saclateni/ζ Aur|/l Car|Taiyangshou/χ UMa|Nashira/γ Cap|Angetenar' +
  '/τ4 Eri|/ξ Her|/γ Psc|/π5 Ori|/η Lep|/a Pup|/ε Ser|/Oph|Alshain/β Aql|Ran/ε Eri|Electra/Tau|/δ Aur|/ξ Cyg|/ξ Tau|/Vir|Gr' +
  'umium/ξ Dra|/ν Oct|Hydor/λ Aqr|Baten Kaitos/ζ Cet|/γ Her|/τ Cyg|/c Vel|Muliphen/γ Oph|/β Dor|Arsh al Jauzah/δ Lep|/β Mon' +
  '|Manubrij/ο Sgr|/ι Cyg|/α Lac|Miram/η Per|/ν Per|Secunda Hyadum/δ Tau|/σ Ori|/β Vol|/b Vel|/η Ara|Sualocin/α Del|Yen/ζ C' +
  'ap|/ι Peg|/γ2 Vol|Propus/ι Gem|/υ UMa|/u Car|/ζ Boo|Albali/ε Aqr|Misam/κ Per|Praecipua/LMi|Alula Australis/ξ UMa|Dalim/α' +
  ' For|Markab/κ1 Pup|Nasak Yamani/δ Ser|Fawaris/κ Cyg|/ο1 Cyg|Theemin/υ2 Eri|/s Car|/γ CrB|/λ And|Alrescha/α Psc|/Lyn|Giau' +
  'sar/λ Dra|Marfik/λ Oph|/ι Her|/μ Hya|/φ Cen|/α Aps|/β Ret|Atik/ο Per|/θ1 Tau|/c Car|/ρ Leo|/p Vel|/γ Mus|/ο Her|Polis/μ ' +
  'Sgr|Tyl/ε Dra|/α Hor|/β Pic|/δ Col|/q Vel|/κ Dra|/τ Cen|/γ Ser|/Her|/α Sct|/μ And|Sceptrum/l Eri|/ε Col|/δ TrA|/γ Aps|/θ' +
  ' Her|Sadachbia/γ Aqr|Maia/Tau|/a Vel|/υ1 Cen|Rijl al Awwa/μ Vir|Iklil/ρ Sco|Tarazed/η Aql|/ε Phe|Mesarthim/γ1 Ari|Rasala' +
  's/μ Leo|/κ1 Lup|/ι Gru|Azha/η Eri|Udra/ο1 CMa|/θ Hya|Zaniah/η Vir|/η Cyg|Ukdah/ι Hya|/π Cen|/d Cen|/ν Tau|/C Hya|/σ Cen|' +
  '/π Lup|Zubenelhakrabi/γ Lib|/τ Her|/ε Her|/ρ1 Sgr|Kitalpha/α Equ|/κ Phe|/δ Phe|/τ Per|/ν Eri|/ζ Vol|/x Car|Jabhat Acrabi' +
  '/ω1 Sco|/Oph|Wurren/ζ Phe|/α Mon|/l Pup|Asellus Australis/δ Cnc|/ν Cyg|/Cas|/ν2 CMa|Nembus/c Per|/η Col|/UMa|/i Car|Arka' +
  'b Prior/β1 Sgr|Rukbat/α Sgr|/ο2 Cyg|/b1 Aqr|Beemim/3 Eri|/ν Aur|/δ Vol|/β Pyx|/ρ Cen|/χ Lup|/ε Pav|/δ1 Gru|Sadalnazi/λ P' +
  'eg|Menkib/ξ Per|/ρ Cyg|/υ Cet'
