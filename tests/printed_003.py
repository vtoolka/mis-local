"""Print-only checks against form 003/у. All names and clinical values are fictional."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

from browser import (NS, ROOT, URL, assert_identical_discharge_copies, download,
                     pick, word_sheet_paragraphs, word_sheets)


def check_discharge(page, path, head, condition):
    text = assert_identical_discharge_copies(path)
    rows = [line.split('Дата подписания: ')[1] for line in text.splitlines() if 'Дата подписания: ' in line]
    assert len(rows) == 2 and rows[0] == rows[1]
    assert rows[0].endswith('Время подписания: '+page.locator('#tDisch').input_value())
    assert text.count('подпись________________') == 2
    treating, manager = text.split('\nЛечащий врач\n')[1].split('\nЗаведующий отделением\n')
    for part in [treating, manager]:
        for label in ['ФИО:', 'Должность:', 'Специальность:', 'подпись', 'Дата подписания:', 'Время подписания:']:
            assert label in part
    assert 'Хирург Первый' in treating and 'Хирург Первый' not in manager
    if head:
        for name in ['Заведующая Учебная', 'Руководитель отделения', 'Хирургия']:
            assert name in manager and name not in treating
    else:
        assert 'ФИО: ___' in manager and 'Должность: ___' in manager and 'Специальность: ___' in manager
    for copy in word_sheet_paragraphs(path)[-2:]:
        for label, expected in [('Результат госпитализации:', 'улучшение - 2'), ('Поступил:', condition)]:
            row = next(p for p in copy if ''.join(p.itertext()).startswith(label))
            assert ''.join(''.join(r.itertext()) for r in row.findall('w:r', NS)
                           if r.find('w:rPr/w:u', NS) is not None) == expected
            if label.startswith('Результат'):
                for option in ['выздоровление - 1', 'без перемен - 3', 'ухудшение - 4']:
                    assert option in ''.join(row.itertext())
    assert page.locator('[data-edit-scope="discharge"] u').all_text_contents().count('улучшение - 2') == 2
    with ZipFile(path) as docx:
        if 'word/settings.xml' in docx.namelist():
            settings = ElementTree.fromstring(docx.read('word/settings.xml'))
            assert settings.find('w:documentProtection', NS) is None
    return text


def check_team(path, names):
    protocol = word_sheets(path)[2]
    team = protocol.split('Состав оперирующей бригады:')[1]
    signed = [line for line in team.splitlines() if 'подпись' in line]
    assert len(signed) == len(names), team
    for name, role in names.items():
        assert sum(name in line and role in line and 'подпись____' in line for line in signed) == 1, name
    return protocol


def test(browser, out):
    context = browser.new_context(offline=True, accept_downloads=True)
    page = context.new_page()
    page.set_default_timeout(5000)
    routes = {URL: ROOT/'index.html'}
    context.route('**/*', lambda r: r.fulfill(path=routes[r.request.url], content_type='text/html'))
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(URL)
    loc = page.locator
    def export(stem):
        return download(page, loc('#docxBtn'), out/(stem+'.docx'))
    def fill(**fields):
        for key, value in fields.items():
            loc('#'+key).fill(value)

    # Reading a legacy profile must neither populate the new role nor rewrite storage.
    legacy = page.evaluate("""() => {
        const old = JSON.stringify(defaultProfile());
        localStorage.setItem(profileKey,old);
        return old;
    }""")
    page.reload()
    assert page.evaluate('localStorage.getItem(profileKey)') == legacy
    fill(fio='Пациентка Учебная Примеровна', card='УЧ-530', dob='1980-02-04',
         residence='Учебный город, дом 17', stayAddress='Примерная ул., дом 8')
    loc('#sex').select_option('f')
    pick(page, 'blef_up', 'верхних век')
    for section in ['secTeam','secHosp','secLabs']:
        loc('#'+section+' > summary').click()
    loc('#scen [data-sc="local"]').click()
    blank = export('blank')
    signatures = assert_identical_discharge_copies(blank).split('\nЛечащий врач\n')[1]
    for field in ['ФИО: ___', 'Должность: ___', 'Специальность: ___', 'подпись___']:
        assert signatures.count(field) == 2
    assert 'оперирующий врач:' not in check_team(blank, {})
    assert 'в пределах референсных значений' not in word_sheets(blank)[1]
    fill(doctor='Хирург Первый', position='Лечащий хирург', specialty='Пластическая хирургия',
         nurse='Сестра Первая', anesth='Анестезиолог Учебный', anesNurse='Сестра Вторая',
         dop='2030-04-11', tOpEnd='11:15', tDisch='17:45')
    solo = {'Хирург Первый':'оперирующий врач', 'Сестра Первая':'операционная медицинская сестра'}
    empty = export('local-empty')
    text = check_discharge(page, empty, False, '')
    assert '09 час. 00 мин.' not in text and '17 час. 45 мин.' in text
    assert text.count('Дата подписания: 11.04.2030 Время подписания: 17:45') == 2
    assert all(loc('#'+k).get_attribute('placeholder') == 'обл., г., ул., д., кв.' for k in ['residence','stayAddress'])
    assert 'обл., г., ул., д., кв.' not in text
    protocol = check_team(empty, solo)
    assert '________ мл' in protocol and 'минимальная' not in protocol
    assert '1 степень' not in protocol and 'без осложнений' not in protocol
    assert 'Состав бригады анестезиологии' not in protocol
    assert 'ассистирующий врач' not in protocol and 'Сестра Вторая' not in protocol
    assert 'Анестезиолог Учебный' not in protocol
    loc('#careSetting').select_option('hospital')
    fill(admissionDate='2030-04-11', admissionTime='08:12', bloodLoss='0')
    local = export('local-day')
    assert '0 мл' in check_team(local, solo)
    text = check_discharge(page, local, False, 'в стационар - 1')
    assert 'Количество дней нахождения в медицинской организации: 1' in text
    assert page.evaluate('localStorage.getItem(profileKey)') == legacy

    loc('#hdrBtn').click()
    settings = loc('#personal-dialog')
    def button(name):
        return settings.get_by_role('button', name=name, exact=True)
    for label, value in [('Юридическое лицо','ООО Учебная клиника'), ('ОГРН','0000000000530'),
                         ('Наименование отделения','Отделение учебное')]:
        settings.get_by_label(label, exact=True).fill(value)
    button('Бригада').click()
    button('Добавить сотрудника').click()
    for label, value in [('ФИО','Врач Из Профиля'),('Должность','Врач-хирург'),('Специальность','Общая хирургия')]:
        settings.get_by_label(label, exact=True).fill(value)
    settings.locator('summary',has_text='Заведующий отделением').click()
    for label, value in [('ФИО заведующего','Заведующая Учебная'),('Должность заведующего','Руководитель отделения'),
                         ('Специальность заведующего','Хирургия')]:
        settings.get_by_label(label, exact=True).fill(value)
    button('Импорт и экспорт').click()
    with TemporaryDirectory() as tmp:
        profile = download(page, button('Экспорт настроек JSON'), Path(tmp)/'profile.json')
        saved = json.loads(profile.read_text())['profile']
        assert saved['departmentHead']['name'] == 'Заведующая Учебная'
        assert 'УЧ-530' not in profile.read_text()
        routes[URL+'portable'] = download(page, button('Скачать мой конструктор'), Path(tmp)/'offline.html')
        other = page.context.new_page()
        other.goto(URL+'portable')
        pick(other, 'blef_up', 'верхних век')
        other.locator('#secTeam > summary').click()
        other.locator('#doctorSel').select_option(label='Врач Из Профиля')
        assert other.locator('#specialty').input_value() == 'Общая хирургия'
        other.locator('#secHosp > summary').click()
        other.locator('#scen [data-sc="night"]').click()
        other.locator('#careSetting').select_option('hospital')
        other.locator('#dop').fill('2030-04-11')
        other.locator('#admissionDate').fill('2030-04-10')
        night = download(other, other.locator('#docxBtn'), out/'night.docx')
        discharge = assert_identical_discharge_copies(night)
        for value in ['Врач Из Профиля','Врач-хирург','Общая хирургия','Заведующая Учебная',
                      '10 апреля 2030 г.', '12 апреля 2030 г.', 'Количество дней нахождения в медицинской организации: 3']:
            assert value in discharge, value
        assert 'УЧ-530' not in discharge and 'Примеровна' not in discharge
        assert discharge.count('Дата подписания: 12.04.2030 Время подписания: 12:00') == 2
        other.close()
    button('Закрыть').click()
    pick(page, 'temporal', 'височный лифтинг')
    loc('#doc2On').check()
    loc('#ops2List input[value="temporal"]').check()
    loc('#extAdd').click()
    fill(assistant='Ассистент Первый',doctor2='Хирург Второй',assistant2='Ассистент Второй',
         extName='Хирург Внешний',extOp='учебный этап',extAsst='Ассистент Внешний')
    loc('#scen [data-sc="day"]').click()
    loc('#careSetting').select_option('day')
    loc('#protocol-fields').locator('..').locator('summary').click()
    loc('#abilityChoices').get_by_role('button',name='Временно утрачена').click()
    assert loc('#workAbility').input_value() == 'Временно утрачена'
    assert loc('#sickLeave').is_hidden()
    loc('#sickLeaveStatus').select_option('none')
    assert 'не оформлялся' in assert_identical_discharge_copies(export('no-sick-leave'))
    loc('#sickLeaveStatus').select_option('issued')
    fill(protocolNumber='ОП-999',opRisk='Учебный риск',instruments='22',swabs='17',
         bloodLoss='47,5',opComplications='Учебная запись 1',specimen='Материал 123',specimenTo='Лаборатория 55',
         opResult='Учебный результат',postComplications='Учебная запись 2',
         workAbility='Временно утрачена',sickLeave='№ 012345 с 11.04.2030 по 14.04.2030',
         treatment='Тестовая запись о проведённом лечении',labs='Учебное обследование')
    loc('#secRec > summary').click()
    assert loc('#abx').input_value() == loc('#abxOut').input_value() == ''
    loc('#abxInChoices').get_by_role('button',name='Цефтриаксон 1,0',exact=True).click()
    loc('#abxOutChoices').get_by_role('button',name='Амоксиклав',exact=True).click()
    assert 'Ceftriaxoni' in loc('#abx').input_value() and 'Амоксиклав' in loc('#abxOut').input_value()
    assert loc('#treatmentFromProtocol').is_disabled()
    fill(protocolTreatment='Подтверждённое применение: изделие ТЕСТ\nПодтверждённое применение: изделие ТЕСТ')
    loc('#treatmentFromProtocol').click()
    loc('#treatmentFromProtocol').click()
    assert loc('#treatment').input_value() == 'Тестовая запись о проведённом лечении\nПодтверждённое применение: изделие ТЕСТ'
    combined = export('combined')
    text = check_discharge(page, combined, True, 'в дневной стационар - 2')
    for value in ['ООО Учебная клиника','0000000000530','Отделение учебное','Номер медицинской карты: УЧ-530',
                  'Пациентка Учебная Примеровна','04.02.1980','Пол: женский','Учебный город','Примерная ул.',
                  '08 час. 12 мин.','17 час. 45 мин.','ОП-999','10 час. 00 мин.', '11 час. 15 мин.',
                  'Временно утрачена','012345 с 11.04.2030 по 14.04.2030','Учебный результат','Учебная запись 2',
                  'Тестовая запись о проведённом лечении','Учебное обследование','Z41.1','Лечащий хирург','Пластическая хирургия']:
        assert value in text, value
    assert 'Учебная запись 1' not in text
    treatment = text.split('ПРИМЕНЕНИЕ ЛЕКАРСТВЕННЫХ ПРЕПАРАТОВ')[1].split('Выявленные реакции')[0]
    assert 'Подтверждённое применение: изделие ТЕСТ' in treatment
    assert 'Амоксиклав' not in treatment and 'Ceftriaxoni' not in treatment
    assert 'Амоксиклав' in text.split('РЕКОМЕНДОВАНО:')[1]
    assert 'Ceftriaxoni' in word_sheets(combined)[2]
    loc('#abxInChoices').get_by_role('button',name='Без антибиотика',exact=True).click()
    assert loc('#abx').input_value() == '' and loc('#abxOut').input_value() != ''
    assert text.count('17 час. 45 мин.') == 1
    protocol = check_team(combined, {**solo,'Хирург Второй':'оперирующий врач','Хирург Внешний':'оперирующий врач',
        'Ассистент Первый':'ассистирующий врач','Ассистент Второй':'ассистирующий врач',
        'Ассистент Внешний':'ассистирующий врач','Анестезиолог Учебный':'врач-анестезиолог-реаниматолог',
        'Сестра Вторая':'медицинская сестра-анестезист'})
    for value in ['ОП-999','Учебный риск','инструменты: 22, салфетки: 17','47,5 мл','Учебная запись 1',
                  'Материал 123','Лаборатория 55']:
        assert value in protocol, value
    first, preop, _, exam = word_sheets(combined)[:4]
    for doc in [first,exam]:
        assert 'Хирург Первый' in doc and 'Пластическая хирургия' in doc
        assert 'Хирург Внешний' not in doc and 'Хирург Второй' not in doc
    assert 'период освобождения от работы' in first and 'Внешняя причина' in first
    assert '08 час. 12 мин.' in preop and 'дата подписания пациентом' in preop
    assert 'Дата рождения (возраст): 04.02.1980' in preop and 'Дата рождения (возраст): 04.02.1980' in protocol
    assert 'План обследования' in exam and 'План лечения' in exam and 'подпись' in exam
    # A manual entry on the first copy propagates to the second but not the next patient.
    row = loc('[data-page="discharge-1"] p').filter(has_text='Выявленные реакции')
    row.fill('Выявленные реакции: учебная правка')
    assert 'учебная правка' in assert_identical_discharge_copies(export('edited'))
    loc('#newPatient').click()
    assert all(loc('#'+key).input_value()=='' for key in ['bloodLoss','admissionTime','specimen','protocolNumber','residence','careSetting','treatment','protocolTreatment','workAbility','sickLeaveStatus','sickLeave','abxOut'])
    pick(page,'aug','периареолярный доступ')
    fill(implBrand='Изделие Тест',implSnR='RIGHT-7',implSnL='LEFT-8',implCount='2',implMRI='По паспорту ТЕСТ',bloodLoss='5 мл')
    implant = export('implant')
    protocol = word_sheets(implant)[2]
    for value in ['Изделие Тест','RIGHT-7','LEFT-8','количество: 2','По паспорту ТЕСТ','5 мл']:
        assert value in protocol
    assert 'мл мл' not in protocol and 'Материал 123' not in protocol
    fresh = assert_identical_discharge_copies(implant)
    assert 'Заведующая Учебная' in fresh
    for value in ['учебная правка','Примеровна','012345','УЧ-530','Материал 123','Учебное обследование']:
        assert value not in fresh
    loc('#newPatient').click()
    assert all(loc('#'+key).input_value()=='' for key in ['implBrand','implSnR','implSnL','implCount','implMRI'])
    pick(page,'blef_up','верхних век')
    loc('#modeSeg [data-m="exam"]').click()
    exam = word_sheets(export('exam'))[0]
    assert 'План лечения' in exam and 'Назначения:' in exam and 'Обоснование диагноза' in exam
    assert not errors,errors
    context.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chromium')
    parser.add_argument('--out',type=Path)
    args = parser.parse_args()
    if args.out:
        args.out.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw, TemporaryDirectory() as tmp:
        browser = pw.chromium.launch(executable_path=args.chromium, args=['--no-sandbox'])
        test(browser, args.out or Path(tmp))
        browser.close()
        print('003/у: DOCX, роли, профили, подписи, подчёркивание и сброс проверены')
