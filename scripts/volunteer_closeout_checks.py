"""Gateway assertions for read-only volunteer data during campaign closeout."""


def check_volunteer_closeout(request, campaign, activity, group, registration, lead, coordinator, volunteer):
    lead_token = lead['token']
    coordinator_token = coordinator['token']
    volunteer_token = volunteer['token']
    own_path = f'/api/volunteers/me/registrations/{registration}'
    mine = request('GET', own_path, volunteer_token)
    offers = mine['offers']
    review_path = f'/api/volunteers/registrations/{registration}'
    request('GET', review_path, coordinator_token, label='Closeout preserves coordinator roster history')
    request('POST', review_path + '/review', coordinator_token,
            {'decision': 'APPROVE', 'assignedGroupIds': [group], 'note': 'Closeout guard check.'},
            409, label='Closeout rejects roster reassignment')
    request('DELETE', review_path, coordinator_token, expected=409,
            label='Closeout rejects roster removal')
    request('POST', own_path + '/withdraw', volunteer_token, expected=409,
            label='Closeout rejects withdrawal of a recorded participant')
    if offers:
        request('POST', f"{own_path}/offers/{offers[0]['id']}", volunteer_token, {'accept': False},
                409, label='Closeout rejects edits to an existing offer')

    task_path = '/api/volunteers/tasks'
    task_input = {
        'name': 'Late closeout task', 'description': 'Block all writes during closeout', 'requiredVolunteers': 1,
    }
    request('POST', task_path, lead_token,
            {**task_input, 'campaignId': campaign, 'activityId': activity, 'groupId': group},
            409, label='Closeout rejects creation of new volunteer tasks')
    tasks = request('GET', f'/api/volunteers/campaigns/{campaign}/activities/{activity}/groups/{group}/tasks', lead_token,
                    label='Closeout preserves the activity task list')
    if tasks:
        existing = tasks[0]
        task = f"{task_path}/{existing['id']}"
        request('PUT', task, lead_token, task_input, 409, label='Closeout rejects edits to recorded tasks')
        request('DELETE', task, lead_token, expected=409, label='Closeout rejects deletion of recorded tasks')
        request('POST', task + '/assignments', lead_token, {'registrationIds': [registration]}, 409,
                label='Closeout rejects new task assignments')
        assignments = [row for row in existing['assignments'] if row['registrationId'] == registration]
        if assignments:
            assignment = assignments[0]['id']
            request('DELETE', f'{task}/assignments/{assignment}', lead_token, expected=409,
                    label='Closeout rejects removal of a task assignment')
            volunteer_task = f'/api/volunteers/me/tasks/{assignment}'
            request('POST', volunteer_task + '/response', volunteer_token, {'accept': True}, 409,
                    label='Closeout rejects responses to a recorded task')
            request('POST', volunteer_task + '/complete', volunteer_token, {}, 409,
                    label='Closeout rejects completion changes to a recorded task')
