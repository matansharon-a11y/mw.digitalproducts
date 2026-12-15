-- The sales order everywhere (Matan, 14 Dec 2026): the Lightroom Classic plugin, MWP Presets, MWP Photoshop Plugin Panel,
-- MWP Field Guides (with the single guides right before the set, as before). Bundles keep 50-80.
update products set sort_order = 20 where slug = 'mwp-presets';
update products set sort_order = 30 where slug = 'mwp-panel';
