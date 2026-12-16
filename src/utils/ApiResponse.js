/**
 * Uniform success envelope (contract §1.2): { success, message, data }.
 * Controllers never build response bodies by hand — they call this.
 */
export class ApiResponse {
  static success(res, message = 'Success', data = null, statusCode = 200) {
    return res.status(statusCode).json({ success: true, message, data });
  }
}
