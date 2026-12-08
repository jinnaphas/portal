/* =========================================================================
 *  Precise Portal — การเชื่อมต่อฐานข้อมูล (Supabase)
 *
 *  key ด้านล่างเป็น "publishable key" ซึ่งออกแบบมาให้อยู่ในหน้าเว็บได้อย่างปลอดภัย
 *  สิทธิ์การแก้ไขทั้งหมดถูกควบคุมที่ฐานข้อมูล (Row Level Security):
 *    - ผู้เข้าชมทั่วไป  : อ่านเนื้อหาสาธารณะได้อย่างเดียว
 *    - Admin          : ต้องเข้าสู่ระบบด้วยรหัสผ่านที่หน้า admin.html จึงจะแก้ไขได้
 * ========================================================================= */
window.PORTAL_BACKEND = {
  url: 'https://fiwghyukmfggmdcermvr.supabase.co',
  key: 'sb_publishable_MdtQFcy6c35LNHPaaUp9sA_FoXOXF00',
  adminEmail: 'admin@portal.example.com',   // บัญชี Admin (หน้า Admin ให้กรอกแค่รหัสผ่าน)
  bucket: 'portal-files'                    // ที่เก็บไฟล์ PDF / เอกสาร / รูป
};
