-- «Qué suele pedir»: una línea por cliente para la pizarra del inicio (producto, grosor, con/sin piel...).
alter table contacts add column if not exists usual_order text;
alter table contacts drop constraint if exists contacts_usual_order_length_check;
alter table contacts add constraint contacts_usual_order_length_check check (usual_order is null or char_length(usual_order) <= 300);
