#include "task.h"

void pid_init(pid_ctrl_t *pid, float kp, float ki, float kd, float out_min, float out_max)
{
    *pid = (pid_ctrl_t){.kp = kp, .ki = ki, .kd = kd, .out_min = out_min, .out_max = out_max};
}

void pid_reset(pid_ctrl_t *pid)
{
    pid->integral = 0.0f;
    pid->has_prev = false;
}

float pid_update(pid_ctrl_t *pid, float setpoint, float measurement, float dt)
{
    float error = setpoint - measurement;
    float integral = pid->integral + pid->ki * error * dt;
    float derivative = 0.0f;
    if (pid->has_prev) {
        /* По измерению, а не по ошибке: скачок уставки не даёт выброса */
        derivative = -pid->kd * (measurement - pid->prev_measurement) / dt;
    }
    pid->prev_measurement = measurement;
    pid->has_prev = true;

    float out = pid->kp * error + integral + derivative;
    if (out > pid->out_max) {
        if (error < 0.0f) {
            pid->integral = integral; /* ошибка уже тянет выход обратно */
        }
        return pid->out_max;
    }
    if (out < pid->out_min) {
        if (error > 0.0f) {
            pid->integral = integral;
        }
        return pid->out_min;
    }
    pid->integral = integral;
    return out;
}
