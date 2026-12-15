-- Vreymar Hardware: starting product measurements for Estimate AI (December 15, 2026)
--
-- Fills in products.specs: the sizes and amounts Estimate AI needs to turn a project
-- ("tile a 2 x 3 m floor", "build a 10 m hollow-block fence", "repaint a 4 x 5 m room") into quantities:
-- piece sizes, weight or volume per unit, area or length one unit covers, and pieces per unit.
--
-- Run once in Supabase > SQL Editor > + new query > paste > Run,
-- AFTER update-products.sql (that file adds the specs column and the vh_specs_ok check).
-- Safe to run again: it only fills items that have no measurements yet, all or nothing,
-- so it never overwrites what staff entered in Products & stock.
--
-- Sizes come from each item's name, description and unit. Every standard or typical figure
-- (coverage, pieces per kg, effective widths, nominal weights) says so in the item's note:
-- staff should check those against the label.
-- Items with nothing to measure for estimating (most hand tools, safety gear, locks, fixtures
-- with no size given) are left out on purpose.

begin;


-- 1. Fasteners: bolt and screw sizes; nails sold by the kilo (typical pieces per kg where a standard table exists)
update products set specs = '{"length":{"v":50,"u":"mm"},"diameter":{"v":12,"u":"mm"},"note":"M12 = 12 mm thread diameter; the 50 mm length is measured under the head."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-001'; -- Hex Bolt M12 × 50mm
update products set specs = '{"diameter":{"v":12,"u":"mm"},"note":"Fits M12 bolts (12 mm thread)."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-002'; -- Steel Nut M12
update products set specs = '{"length":{"v":3,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-003'; -- Flathead Wood Screw 3"
update products set specs = '{"length":{"v":6,"u":"in"},"diameter":{"v":0.75,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-004'; -- Anchor Bolt 3/4" × 6"
update products set specs = '{"length":{"v":1,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-TM1'; -- Tekscrew Metal 1"
update products set specs = '{"length":{"v":1.5,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-TM1H'; -- Tekscrew Metal 1-1/2"
update products set specs = '{"length":{"v":2,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-TM2'; -- Tekscrew Metal 2"
update products set specs = '{"length":{"v":2.5,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-TM2H'; -- Tekscrew Metal 2-1/2"
update products set specs = '{"length":{"v":3,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-TM3'; -- Tekscrew Metal 3"
update products set specs = '{"length":{"v":1,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-TW1'; -- Tekscrew Wood 1"
update products set specs = '{"length":{"v":1.5,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-TW1H'; -- Tekscrew Wood 1-1/2"
update products set specs = '{"length":{"v":2,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-TW2'; -- Tekscrew Wood 2"
update products set specs = '{"length":{"v":2.5,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-TW2H'; -- Tekscrew Wood 2-1/2"
update products set specs = '{"length":{"v":3,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-TW3'; -- Tekscrew Wood 3"
update products set specs = '{"diameter":{"v":0.125,"u":"in"},"pack":{"v":300,"u":"pcs"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-007'; -- Blind Rivet 1/8" (300 pcs)
update products set specs = '{"length":{"v":1,"u":"in"},"weight":{"v":1,"u":"kg"},"pack":{"v":1800,"u":"pcs"},"note":"Pieces per kg is a typical figure from standard nail tables; it varies with the wire gauge, so count a sample if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-CN1'; -- Common Wire Nails 1" (1kg)
update products set specs = '{"length":{"v":1.5,"u":"in"},"weight":{"v":1,"u":"kg"},"pack":{"v":650,"u":"pcs"},"note":"Pieces per kg is a typical figure from standard nail tables; it varies with the wire gauge, so count a sample if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-CN1H'; -- Common Wire Nails 1-1/2" (1kg)
update products set specs = '{"length":{"v":2,"u":"in"},"weight":{"v":1,"u":"kg"},"pack":{"v":365,"u":"pcs"},"note":"Pieces per kg is a typical figure from standard nail tables; it varies with the wire gauge, so count a sample if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-005'; -- Common Wire Nails 2" (1kg)
update products set specs = '{"length":{"v":2.5,"u":"in"},"weight":{"v":1,"u":"kg"},"pack":{"v":225,"u":"pcs"},"note":"Pieces per kg is a typical figure from standard nail tables; it varies with the wire gauge, so count a sample if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-CN2H'; -- Common Wire Nails 2-1/2" (1kg)
update products set specs = '{"length":{"v":3,"u":"in"},"weight":{"v":1,"u":"kg"},"pack":{"v":145,"u":"pcs"},"note":"Pieces per kg is a typical figure from standard nail tables; it varies with the wire gauge, so count a sample if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-CN3'; -- Common Wire Nails 3" (1kg)
update products set specs = '{"length":{"v":4,"u":"in"},"weight":{"v":1,"u":"kg"},"pack":{"v":65,"u":"pcs"},"note":"Pieces per kg is a typical figure from standard nail tables; it varies with the wire gauge, so count a sample if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-CN4'; -- Common Wire Nails 4" (1kg)
update products set specs = '{"length":{"v":1,"u":"in"},"weight":{"v":1,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-KN1'; -- Concrete Nails 1" (1kg)
update products set specs = '{"length":{"v":1.5,"u":"in"},"weight":{"v":1,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-KN1H'; -- Concrete Nails 1-1/2" (1kg)
update products set specs = '{"length":{"v":2,"u":"in"},"weight":{"v":1,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-006'; -- Concrete Nails 2" (1kg)
update products set specs = '{"length":{"v":2.5,"u":"in"},"weight":{"v":1,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-KN2H'; -- Concrete Nails 2-1/2" (1kg)
update products set specs = '{"length":{"v":3,"u":"in"},"weight":{"v":1,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-KN3'; -- Concrete Nails 3" (1kg)
update products set specs = '{"length":{"v":4,"u":"in"},"weight":{"v":1,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-KN4'; -- Concrete Nails 4" (1kg)
update products set specs = '{"length":{"v":1,"u":"in"},"weight":{"v":1,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-FN1'; -- Finishing Nails 1" (1kg)
update products set specs = '{"length":{"v":1.5,"u":"in"},"weight":{"v":1,"u":"kg"},"pack":{"v":1300,"u":"pcs"},"note":"Pieces per kg is a typical figure from standard nail tables; it varies with the wire gauge, so count a sample if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-FN1H'; -- Finishing Nails 1-1/2" (1kg)
update products set specs = '{"length":{"v":2,"u":"in"},"weight":{"v":1,"u":"kg"},"pack":{"v":600,"u":"pcs"},"note":"Pieces per kg is a typical figure from standard nail tables; it varies with the wire gauge, so count a sample if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-FN2'; -- Finishing Nails 2" (1kg)
update products set specs = '{"length":{"v":2.5,"u":"in"},"weight":{"v":1,"u":"kg"},"pack":{"v":400,"u":"pcs"},"note":"Pieces per kg is a typical figure from standard nail tables; it varies with the wire gauge, so count a sample if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-FN2H'; -- Finishing Nails 2-1/2" (1kg)
update products set specs = '{"length":{"v":3,"u":"in"},"weight":{"v":1,"u":"kg"},"pack":{"v":265,"u":"pcs"},"note":"Pieces per kg is a typical figure from standard nail tables; it varies with the wire gauge, so count a sample if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'HW-FN3'; -- Finishing Nails 3" (1kg)
update products set specs = '{"weight":{"v":1,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-UN'; -- U-Nails (1kg)
update products set specs = '{"weight":{"v":1,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'HW-HN'; -- Hardiflex Nails (1kg)


-- 2. Power Tools: wattage, and the disc, blade, chuck or bit size that decides which accessories fit
update products set specs = '{"diameter":{"v":4,"u":"in"},"power":{"v":750,"u":"W"},"note":"4 in is the disc size it takes."}'::jsonb where specs = '{}'::jsonb and sku = 'PT-001'; -- Angle Grinder 4"
update products set specs = '{"diameter":{"v":13,"u":"mm"},"power":{"v":500,"u":"W"},"note":"13 mm is the chuck capacity (largest bit shank it holds)."}'::jsonb where specs = '{}'::jsonb and sku = 'PT-002'; -- Electric Drill 13mm
update products set specs = '{"power":{"v":500,"u":"W"}}'::jsonb where specs = '{}'::jsonb and sku = 'PT-003'; -- Jigsaw 500W
update products set specs = '{"diameter":{"v":7.25,"u":"in"},"power":{"v":1400,"u":"W"},"note":"7-1/4 in is the blade size it takes."}'::jsonb where specs = '{}'::jsonb and sku = 'PT-004'; -- Circular Saw 7-1/4"
update products set specs = '{"diameter":{"v":4,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PT-005'; -- Cutting Disc 4" for Metal
update products set specs = '{"diameter":{"v":4,"u":"in"},"pack":{"v":25,"u":"pcs"}}'::jsonb where specs = '{}'::jsonb and sku = 'PT-006'; -- Cutting Disc 4" for Metal (box of 25)
update products set specs = '{"diameter":{"v":4,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PT-007'; -- Diamond Cut-off Disc 4"
update products set specs = '{"diameter":{"v":3,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PT-008'; -- Steel Wire Cup Brush 3"
update products set specs = '{"diameter":{"v":0.5,"u":"in"},"note":"Diameter is the hole size it bores."}'::jsonb where specs = '{}'::jsonb and sku = 'PT-009'; -- Wood Spade Bit 1/2"
update products set specs = '{"diameter":{"v":0.75,"u":"in"},"note":"Diameter is the hole size it bores."}'::jsonb where specs = '{}'::jsonb and sku = 'PT-010'; -- Wood Spade Bit 3/4"
update products set specs = '{"diameter":{"v":1,"u":"in"},"note":"Diameter is the hole size it bores."}'::jsonb where specs = '{}'::jsonb and sku = 'PT-011'; -- Wood Spade Bit 1"


-- 3. Hand Tools: only the trimmer line, a consumable sold by the roll (tools themselves have nothing to estimate)
update products set specs = '{"length":{"v":15,"u":"m"},"diameter":{"v":2.4,"u":"mm"}}'::jsonb where specs = '{}'::jsonb and sku = 'HT-012'; -- Grass Cutter Nylon Line 2.4mm × 15m


-- 4. Electrical: wire size and length per unit, current ratings, wattage, conduit size
update products set specs = '{"current":{"v":20,"u":"A"}}'::jsonb where specs = '{}'::jsonb and sku = 'EL-001'; -- Circuit Breaker 20A
update products set specs = '{"length":{"v":1,"u":"m"},"section":{"v":2.0,"u":"mm²"},"note":"Sold per meter."}'::jsonb where specs = '{}'::jsonb and sku = 'EL-002'; -- THHN Wire 2.0mm² (per meter)
update products set specs = '{"length":{"v":1,"u":"m"},"section":{"v":3.5,"u":"mm²"},"note":"Sold per meter."}'::jsonb where specs = '{}'::jsonb and sku = 'EL-003'; -- THHN Wire 3.5mm² (per meter)
update products set specs = '{"current":{"v":15,"u":"A"}}'::jsonb where specs = '{}'::jsonb and sku = 'EL-004'; -- Duplex Outlet 3-Pin with Plate
update products set specs = '{"current":{"v":10,"u":"A"}}'::jsonb where specs = '{}'::jsonb and sku = 'EL-005'; -- 1-Way Switch with Plate
update products set specs = '{"power":{"v":9,"u":"W"}}'::jsonb where specs = '{}'::jsonb and sku = 'EL-006'; -- LED Bulb 9W Daylight
update products set specs = '{"power":{"v":10,"u":"W"}}'::jsonb where specs = '{}'::jsonb and sku = 'EL-007'; -- LED Downlight 10W
update products set specs = '{"length":{"v":3,"u":"m"},"diameter":{"v":0.5,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'EL-008'; -- PVC Conduit 1/2" × 3m
update products set specs = '{"diameter":{"v":8,"u":"in"},"note":"Nominal fan size; check the cut-out size on the box."}'::jsonb where specs = '{}'::jsonb and sku = 'EL-009'; -- Exhaust Fan 8"
update products set specs = '{"power":{"v":9,"u":"W"}}'::jsonb where specs = '{}'::jsonb and sku = 'EL-010'; -- Omni LED Bulb 9W Daylight
update products set specs = '{"power":{"v":13,"u":"W"}}'::jsonb where specs = '{}'::jsonb and sku = 'EL-011'; -- Philips Essential LED Bulb 13W
update products set specs = '{"length":{"v":1,"u":"m"},"section":{"v":1.31,"u":"mm²"},"note":"Sold per meter. 16/2 means two 16 AWG conductors, about 1.31 mm² each."}'::jsonb where specs = '{}'::jsonb and sku = 'EL-014'; -- Flat Cord 16/2 (per meter)
update products set specs = '{"length":{"v":1,"u":"m"},"note":"Sold per meter."}'::jsonb where specs = '{}'::jsonb and sku = 'EL-015'; -- Speaker Wire (per meter)


-- 5. Plumbing: pipe, valve and fitting sizes, pipe and hose lengths, fixture sizes
update products set specs = '{"length":{"v":10,"u":"ft"},"diameter":{"v":0.5,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-001'; -- PVC Pipe 1/2" S40 × 10ft
update products set specs = '{"length":{"v":10,"u":"ft"},"diameter":{"v":4,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-002'; -- PVC Sanitary Pipe 4" × 10ft
update products set specs = '{"diameter":{"v":0.5,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-003'; -- PVC Elbow 90° 1/2"
update products set specs = '{"diameter":{"v":0.75,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-005'; -- Ball Valve 3/4" Brass
update products set specs = '{"diameter":{"v":0.5,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-006'; -- Gate Valve 1/2" Brass
update products set specs = '{"length":{"v":500,"u":"mm"},"width":{"v":400,"u":"mm"},"note":"Overall size 500 x 400 mm as listed; length is the long side."}'::jsonb where specs = '{}'::jsonb and sku = 'PL-010'; -- Lavatory Sink with Drain
update products set specs = '{"diameter":{"v":4,"u":"in"},"note":"4 in is the drain size as sold; check its outlet size before choosing the pipe."}'::jsonb where specs = '{}'::jsonb and sku = 'PL-011'; -- Floor Drain 4" Stainless
update products set specs = '{"length":{"v":80,"u":"cm"},"width":{"v":50,"u":"cm"},"note":"Overall size 80 x 50 cm as listed; length is the long side."}'::jsonb where specs = '{}'::jsonb and sku = 'PL-012'; -- Kitchen Sink Stainless Single Bowl
update products set specs = '{"diameter":{"v":0.5,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-015'; -- Angle Valve 1/2" Stainless
update products set specs = '{"length":{"v":12,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-016'; -- Flexible Supply Hose 12"
update products set specs = '{"length":{"v":18,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-017'; -- Flexible Supply Hose 18"
update products set specs = '{"length":{"v":20,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-018'; -- Flexible Supply Hose 20"
update products set specs = '{"length":{"v":22,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-019'; -- Flexible Supply Hose 22"
update products set specs = '{"length":{"v":26,"u":"in"}}'::jsonb where specs = '{}'::jsonb and sku = 'PL-020'; -- Flexible Supply Hose 26"


-- 6. Paint & Finish: can or bag size, and the area it covers in ONE coat (typical figures, low end of the maker's range)
update products set specs = '{"volume":{"v":4,"u":"L"},"coverage":{"v":30,"u":"sqm"},"note":"Coverage is for one coat. Boysen lists 30-35 sqm per 4 L as a topcoat; the low end is used. Rough or porous walls take more, so check the label."}'::jsonb where specs = '{}'::jsonb and sku = 'PA-001'; -- Latex Paint White 4L
update products set specs = '{"volume":{"v":4,"u":"L"},"coverage":{"v":30,"u":"sqm"},"note":"Coverage is a typical figure for one coat of water-based paint (Boysen latex: 30-35 sqm per 4 L). Rough block or plaster takes more; check the label."}'::jsonb where specs = '{}'::jsonb and sku = 'PA-002'; -- Masonry Paint Gray 4L
update products set specs = '{"volume":{"v":1,"u":"L"},"coverage":{"v":10,"u":"sqm"},"note":"Coverage is a typical figure for one coat of polyurethane varnish (10-12 sqm per liter). Bare wood soaks up more; check the label."}'::jsonb where specs = '{}'::jsonb and sku = 'PA-003'; -- Wood Varnish Clear 1L
update products set specs = '{"volume":{"v":4,"u":"L"},"coverage":{"v":25,"u":"sqm"},"note":"Coverage is a typical figure for one primer coat (Boysen latex as primer: 25-30 sqm per 4 L). New, porous concrete takes more; check the label."}'::jsonb where specs = '{}'::jsonb and sku = 'PA-004'; -- Concrete Primer 4L
update products set specs = '{"weight":{"v":20,"u":"kg"},"coverage":{"v":18,"u":"sqm"},"note":"Coverage is for one 1 mm coat. Bostik lists up to 20 sqm per 20 kg bag; 18 allows for rough walls. Thicker coats cover less; check the bag."}'::jsonb where specs = '{}'::jsonb and sku = 'PA-005'; -- Skim Coat 20kg
update products set specs = '{"volume":{"v":1,"u":"L"},"coverage":{"v":7.5,"u":"sqm"},"note":"Coverage is for one coat. Boysen lists 30-35 sqm per 4 L, about 7.5 sqm per liter at the low end. Check the label."}'::jsonb where specs = '{}'::jsonb and sku = 'PA-006'; -- Quick Drying Enamel White 1L
update products set specs = '{"volume":{"v":1,"u":"L"},"coverage":{"v":7.5,"u":"sqm"},"note":"Coverage is for one coat. Boysen lists 30-35 sqm per 4 L, about 7.5 sqm per liter at the low end. Check the label."}'::jsonb where specs = '{}'::jsonb and sku = 'PA-007'; -- Quick Drying Enamel Black 1L
update products set specs = '{"volume":{"v":4,"u":"L"},"coverage":{"v":30,"u":"sqm"},"note":"Coverage is for one coat. Boysen lists 30-35 sqm per 4 L; the low end is used. Check the label."}'::jsonb where specs = '{}'::jsonb and sku = 'PA-008'; -- Quick Drying Enamel White 4L


-- 7. Safety: nothing to measure for estimating (all items left out)


-- 8. Lumber & Boards: nominal sizes as the store sells them; a 4 x 8 sheet covers 2.973 sqm before cutting waste
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":4,"u":"ft"},"thickness":{"v":0.75,"u":"in"},"coverage":{"v":2.973,"u":"sqm"},"note":"Nominal 3/4 in (18 mm actual, per the description). Coverage is the full 4 x 8 ft face (1.22 x 2.44 m), before cutting waste."}'::jsonb where specs = '{}'::jsonb and sku = 'LW-001'; -- Marine Plywood 3/4" 4×8
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":4,"u":"in"},"thickness":{"v":2,"u":"in"},"note":"Nominal 2 x 4 in; S4S planing makes it a little smaller. One 8 ft piece is 5.33 board feet."}'::jsonb where specs = '{}'::jsonb and sku = 'LW-002'; -- 2×4 Lumber 8ft Kiln-Dried
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":4,"u":"ft"},"thickness":{"v":0.5,"u":"in"},"coverage":{"v":2.973,"u":"sqm"},"note":"Nominal 1/2 in. Coverage is the full 4 x 8 ft board (1.22 x 2.44 m), before cutting waste."}'::jsonb where specs = '{}'::jsonb and sku = 'LW-003'; -- Gypsum Board 1/2" 4×8
update products set specs = '{"length":{"v":5,"u":"m"}}'::jsonb where specs = '{}'::jsonb and sku = 'LW-004'; -- Metal Furring Channel 5m
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":4,"u":"ft"},"thickness":{"v":0.25,"u":"in"},"coverage":{"v":2.973,"u":"sqm"},"note":"Nominal thickness. Coverage is the full 4 x 8 ft face (1.22 x 2.44 m), before cutting waste."}'::jsonb where specs = '{}'::jsonb and sku = 'LW-O14'; -- Ordinary Plywood 1/4" 4×8
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":4,"u":"ft"},"thickness":{"v":0.5,"u":"in"},"coverage":{"v":2.973,"u":"sqm"},"note":"Nominal thickness. Coverage is the full 4 x 8 ft face (1.22 x 2.44 m), before cutting waste."}'::jsonb where specs = '{}'::jsonb and sku = 'LW-O12'; -- Ordinary Plywood 1/2" 4×8
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":4,"u":"ft"},"thickness":{"v":0.75,"u":"in"},"coverage":{"v":2.973,"u":"sqm"},"note":"Nominal thickness. Coverage is the full 4 x 8 ft face (1.22 x 2.44 m), before cutting waste."}'::jsonb where specs = '{}'::jsonb and sku = 'LW-O34'; -- Ordinary Plywood 3/4" 4×8
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":4,"u":"ft"},"thickness":{"v":0.25,"u":"in"},"coverage":{"v":2.973,"u":"sqm"},"note":"Nominal thickness. Coverage is the full 4 x 8 ft face (1.22 x 2.44 m), before cutting waste."}'::jsonb where specs = '{}'::jsonb and sku = 'LW-M14'; -- Marine Plywood 1/4" 4×8
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":4,"u":"ft"},"thickness":{"v":0.5,"u":"in"},"coverage":{"v":2.973,"u":"sqm"},"note":"Nominal thickness. Coverage is the full 4 x 8 ft face (1.22 x 2.44 m), before cutting waste."}'::jsonb where specs = '{}'::jsonb and sku = 'LW-M12'; -- Marine Plywood 1/2" 4×8
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":4,"u":"in"},"thickness":{"v":1,"u":"in"},"note":"Nominal 1 x 4 in; the finished profile is smaller."}'::jsonb where specs = '{}'::jsonb and sku = 'MD-001'; -- Colonial Baseboard 1×4 Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":6,"u":"in"},"thickness":{"v":1,"u":"in"},"note":"Nominal 1 x 6 in; the finished profile is smaller."}'::jsonb where specs = '{}'::jsonb and sku = 'MD-002'; -- Victorian Baseboard 1×6 Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":6,"u":"in"},"thickness":{"v":1,"u":"in"},"note":"Nominal 1 x 6 in; the finished profile is smaller."}'::jsonb where specs = '{}'::jsonb and sku = 'MD-003'; -- Colonial Cornice 1×6 Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"}}'::jsonb where specs = '{}'::jsonb and sku = 'MD-004'; -- Victorian Cornice Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"}}'::jsonb where specs = '{}'::jsonb and sku = 'MD-005'; -- P. Cornice Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":3,"u":"in"},"thickness":{"v":1,"u":"in"},"note":"Nominal 1 x 3 in; the finished profile is smaller."}'::jsonb where specs = '{}'::jsonb and sku = 'MD-006'; -- Architrave 1×3 Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":3,"u":"in"},"thickness":{"v":1,"u":"in"},"note":"Nominal 1 x 3 in; the finished profile is smaller."}'::jsonb where specs = '{}'::jsonb and sku = 'MD-007'; -- Door Casing 1×3 Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":2,"u":"in"},"thickness":{"v":1,"u":"in"},"note":"Nominal 1 x 2 in; the finished profile is smaller."}'::jsonb where specs = '{}'::jsonb and sku = 'MD-008'; -- Door Casing 1×2 Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"}}'::jsonb where specs = '{}'::jsonb and sku = 'MD-009'; -- Colonial Skirting Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":4,"u":"in"},"thickness":{"v":2,"u":"in"},"note":"Nominal 2 x 4 in; the finished jamb is smaller."}'::jsonb where specs = '{}'::jsonb and sku = 'MD-010'; -- Door Jamb 2×4 Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":6,"u":"in"},"thickness":{"v":2,"u":"in"},"note":"Nominal 2 x 6 in; the finished jamb is smaller."}'::jsonb where specs = '{}'::jsonb and sku = 'MD-011'; -- Door Jamb 2×6 Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"}}'::jsonb where specs = '{}'::jsonb and sku = 'MD-012'; -- Quarter Round Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"}}'::jsonb where specs = '{}'::jsonb and sku = 'MD-013'; -- Tongue and Groove Board Moulding 8ft
update products set specs = '{"length":{"v":8,"u":"ft"}}'::jsonb where specs = '{}'::jsonb and sku = 'MD-014'; -- V-Cut Board Moulding 8ft


-- 9. Masonry & Steel: bag weights, bulk volumes, hollow-block sizes, bar sizes with standard nominal weights
update products set specs = '{"weight":{"v":40,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'MA-001'; -- Portland Cement Type 1 (40kg)
update products set specs = '{"length":{"v":400,"u":"mm"},"height":{"v":200,"u":"mm"},"thickness":{"v":100,"u":"mm"},"coverage":{"v":0.08,"u":"sqm"},"note":"Standard estimating figure: 12.5 blocks per sqm of wall (0.40 x 0.20 m face with mortar joints). Allow extra for breakage."}'::jsonb where specs = '{}'::jsonb and sku = 'MA-002'; -- Concrete Hollow Block 4"
update products set specs = '{"length":{"v":400,"u":"mm"},"height":{"v":200,"u":"mm"},"thickness":{"v":150,"u":"mm"},"coverage":{"v":0.08,"u":"sqm"},"note":"Standard estimating figure: 12.5 blocks per sqm of wall (0.40 x 0.20 m face with mortar joints). Allow extra for breakage."}'::jsonb where specs = '{}'::jsonb and sku = 'MA-003'; -- Concrete Hollow Block 6"
update products set specs = '{"volume":{"v":1,"u":"cu.m"}}'::jsonb where specs = '{}'::jsonb and sku = 'MA-004'; -- Washed Sand
update products set specs = '{"diameter":{"v":0.75,"u":"in"},"volume":{"v":1,"u":"cu.m"},"note":"3/4 in is the nominal stone size."}'::jsonb where specs = '{}'::jsonb and sku = 'MA-005'; -- Gravel 3/4"
update products set specs = '{"length":{"v":6,"u":"m"},"diameter":{"v":10,"u":"mm"},"weight":{"v":3.7,"u":"kg"},"note":"Weight is the standard nominal mass, 0.617 kg per m x 6 m. Actual bars can be lighter; weigh one if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'MA-006'; -- Deformed Bar 10mm × 6m
update products set specs = '{"length":{"v":6,"u":"m"},"diameter":{"v":12,"u":"mm"},"weight":{"v":5.33,"u":"kg"},"note":"Weight is the standard nominal mass, 0.888 kg per m x 6 m. Actual bars can be lighter; weigh one if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'MA-007'; -- Deformed Bar 12mm × 6m
update products set specs = '{"length":{"v":6,"u":"m"},"diameter":{"v":16,"u":"mm"},"weight":{"v":9.47,"u":"kg"},"note":"Weight is the standard nominal mass, 1.578 kg per m x 6 m. Actual bars can be lighter; weigh one if it matters."}'::jsonb where specs = '{}'::jsonb and sku = 'MA-012'; -- Deformed Bar 16mm × 6m
update products set specs = '{"length":{"v":60,"u":"m"},"diameter":{"v":1.6,"u":"mm"},"weight":{"v":1,"u":"kg"},"note":"#16 gauge is about 1.6 mm. Length is approximate: about 60 m per kg, worked out from the gauge. Check the coil."}'::jsonb where specs = '{}'::jsonb and sku = 'MA-008'; -- Tie Wire #16 (1kg)
update products set specs = '{"weight":{"v":4,"u":"kg"},"coverage":{"v":3,"u":"sqm"},"note":"Coverage is a typical figure for one coat: Sika lists 1-2 kg per sqm per coat for cementitious waterproofing. Apply at least 2 coats; check the label."}'::jsonb where specs = '{}'::jsonb and sku = 'MA-009'; -- Waterproofing Slurry 4kg
update products set specs = '{"weight":{"v":1,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'MA-010'; -- Portland Cement (repacked) 1kg
update products set specs = '{"weight":{"v":2,"u":"kg"}}'::jsonb where specs = '{}'::jsonb and sku = 'MA-011'; -- Portland Cement (repacked) 2kg


-- 10. Tiles & Flooring: tile sizes and the area one piece covers; adhesive and grout bag sizes and coverage
update products set specs = '{"length":{"v":30,"u":"cm"},"width":{"v":30,"u":"cm"},"coverage":{"v":0.09,"u":"sqm"},"note":"Coverage is the tile face (0.30 x 0.30 m), about 11 pcs per sqm. Add 5-10% for cuts and breakage."}'::jsonb where specs = '{}'::jsonb and sku = 'TL-001'; -- Ceramic Floor Tile 30×30 Anti-slip
update products set specs = '{"length":{"v":30,"u":"cm"},"width":{"v":20,"u":"cm"},"coverage":{"v":0.06,"u":"sqm"},"note":"Coverage is the tile face (0.30 x 0.20 m), about 17 pcs per sqm. Add 5-10% for cuts and breakage."}'::jsonb where specs = '{}'::jsonb and sku = 'TL-002'; -- Ceramic Wall Tile 20×30 Glossy
update products set specs = '{"length":{"v":60,"u":"cm"},"width":{"v":60,"u":"cm"},"coverage":{"v":0.36,"u":"sqm"},"note":"Coverage is the tile face (0.60 x 0.60 m), about 2.8 pcs per sqm. Add 5-10% for cuts and breakage."}'::jsonb where specs = '{}'::jsonb and sku = 'TL-003'; -- Porcelain Floor Tile 60×60
update products set specs = '{"weight":{"v":25,"u":"kg"},"coverage":{"v":4,"u":"sqm"},"note":"Coverage is a typical figure: the description says 4-5 sqm per bag and the low end is used. Big tiles or a deeper trowel notch use more; check the bag."}'::jsonb where specs = '{}'::jsonb and sku = 'TL-004'; -- Tile Adhesive 25kg
update products set specs = '{"weight":{"v":2,"u":"kg"},"coverage":{"v":7,"u":"sqm"},"note":"Coverage is a typical figure for 30 x 30 cm tiles with 3 mm joints (about 0.3 kg per sqm). Bigger tiles or thinner joints go further; check the pack."}'::jsonb where specs = '{}'::jsonb and sku = 'TL-005'; -- Tile Grout 2kg White


-- 11. Roofing: sheet sizes and effective coverage after laps; purlin size; screws per box
update products set specs = '{"length":{"v":8,"u":"ft"},"width":{"v":0.76,"u":"m"},"coverage":{"v":1.66,"u":"sqm"},"note":"Width is the usual PH effective width after side lap. Coverage allows a 0.25 m end lap (0.76 x 2.19 m); typical figure, check the laps used."}'::jsonb where specs = '{}'::jsonb and sku = 'RF-001'; -- GI Corrugated Sheet 8ft Ga.26
update products set specs = '{"length":{"v":1,"u":"m"},"note":"Sold per meter of sheet length, cut to size. Effective width varies by rib profile (0.74-1.07 m across PH makers); confirm with the supplier."}'::jsonb where specs = '{}'::jsonb and sku = 'RF-002'; -- Long-Span Pre-painted Roofing
update products set specs = '{"pack":{"v":100,"u":"pcs"}}'::jsonb where specs = '{}'::jsonb and sku = 'RF-003'; -- Roofing Tek Screw (box of 100)
update products set specs = '{"length":{"v":6,"u":"m"},"width":{"v":2,"u":"in"},"height":{"v":3,"u":"in"},"note":"2 x 3 in C-section: 2 in flange (width), 3 in web (height). Steel thickness is not stated."}'::jsonb where specs = '{}'::jsonb and sku = 'RF-004'; -- C-Purlins 2"×3" × 6m


-- 12. Doors & Hardware: door sizes and hinge sizes (locks and handles have nothing to estimate)
update products set specs = '{"width":{"v":70,"u":"cm"},"height":{"v":200,"u":"cm"},"note":"Size as named; check whether 70 x 200 cm is the door leaf or the frame before making the opening."}'::jsonb where specs = '{}'::jsonb and sku = 'DH-001'; -- PVC Door with Frame 70×200
update products set specs = '{"width":{"v":80,"u":"cm"},"height":{"v":210,"u":"cm"}}'::jsonb where specs = '{}'::jsonb and sku = 'DH-002'; -- Flush Door Panel 80×210
update products set specs = '{"height":{"v":4,"u":"in"},"pack":{"v":2,"u":"pcs"},"note":"4 in is the leaf height. One pair = 2 hinges."}'::jsonb where specs = '{}'::jsonb and sku = 'DH-004'; -- Door Hinges 4" (pair)
update products set specs = '{"height":{"v":4,"u":"in"},"pack":{"v":2,"u":"pcs"},"note":"4 in is the leaf height. One pair = 2 hinges."}'::jsonb where specs = '{}'::jsonb and sku = 'DH-016'; -- Amerilock Stainless Door Hinge 4" (pair)
update products set specs = '{"width":{"v":3,"u":"in"},"height":{"v":3,"u":"in"},"pack":{"v":2,"u":"pcs"},"note":"3 x 3 in: leaf height x open width. Pack of 2 hinges."}'::jsonb where specs = '{}'::jsonb and sku = 'DH-017'; -- Stanley Door Hinge 3×3" (2-pack)


-- 13. Adhesives & Sealants: pack sizes as named
update products set specs = '{"weight":{"v":3,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-001'; -- Mighty Bond Instant Glue 3g
update products set specs = '{"weight":{"v":10,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-002'; -- Mighty Bond Instant Glue 10g Bottle
update products set specs = '{"weight":{"v":3,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-003'; -- Bulldog Superglue All Purpose 3g
update products set specs = '{"weight":{"v":3,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-004'; -- Bulldog Steel Superglue 3g
update products set specs = '{"weight":{"v":30,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-005'; -- No More Nails Adhesive 30g
update products set specs = '{"weight":{"v":100,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-006'; -- No More Nails Adhesive 100g
update products set specs = '{"weight":{"v":35,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-007'; -- Epoxy All Purpose 35g Tube
update products set specs = '{"weight":{"v":15,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-010'; -- Durasteel Five Epoxy 15g
update products set specs = '{"weight":{"v":35,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-011'; -- Durasteel Five Epoxy 35g
update products set specs = '{"weight":{"v":85,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-012'; -- Elastoseal Sealant 85g Pouch
update products set specs = '{"weight":{"v":250,"u":"g"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-013'; -- Elastoseal Roofing Sealant 250g Pouch
update products set specs = '{"volume":{"v":0.25,"u":"L"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-014'; -- Super Vulcaseal 1/4 Liter
update products set specs = '{"volume":{"v":0.5,"u":"L"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-015'; -- Super Vulcaseal 1/2 Liter
update products set specs = '{"volume":{"v":1,"u":"L"}}'::jsonb where specs = '{}'::jsonb and sku = 'AD-016'; -- Super Vulcaseal 1 Liter


commit;
