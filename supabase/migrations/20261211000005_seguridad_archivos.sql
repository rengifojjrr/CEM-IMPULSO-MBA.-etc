-- Seguridad, punto 12 (docs/SEGURIDAD.md): qué se puede subir al almacén público.
--
-- cem-assets es el único depósito PÚBLICO de la aplicación: lo que hay dentro
-- se sirve a cualquiera por su dirección, desde el dominio del proyecto de
-- Supabase. Tenía tamaño y tipos sin límite, y cada cuenta puede escribir en
-- su carpeta perfiles/<su uid>/ (la foto y el portafolio). La pantalla sólo
-- ofrece imágenes, pero saltándose la pantalla una cuenta podía subir ahí un
-- .html o un .svg con un script y darle a alguien el enlace: una página falsa
-- servida desde una dirección del proyecto. Los otros depósitos de la
-- aplicación (comprobantes, identidad, regalos) ya tenían tipos y tamaño.
--
-- Lo que hay hoy en cem-assets (11/12/2026): imágenes JPEG y PNG, un PDF y un
-- texto plano de prueba. Lo que se deja: imágenes, PDF, texto, hojas y
-- documentos de Office, ZIP, audio y vídeo MP4, y el «sin tipo» que pone el
-- navegador cuando no sabe (se sirve como descarga, nunca como página). Fuera
-- quedan HTML, SVG, JavaScript y cualquier otro que el navegador pinte.
-- Cincuenta megas por archivo: los vídeos van a YouTube.
--
-- Y en la carpeta de cada persona, además, sólo imágenes por la extensión: es
-- la única carpeta donde escribe alguien que no es del equipo.

update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array[
         'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
         'application/pdf', 'text/plain', 'text/csv',
         'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
         'application/zip', 'application/x-zip-compressed', 'application/octet-stream',
         'audio/mpeg', 'audio/mp4', 'video/mp4']
 where id = 'cem-assets';

drop policy if exists cem_assets_escritura_perfil on storage.objects;
create policy cem_assets_escritura_perfil on storage.objects for insert to authenticated
  with check (bucket_id = 'cem-assets'
              and (storage.foldername(name))[1] = 'perfiles'
              and (storage.foldername(name))[2] = (select auth.uid())::text
              and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'));
